import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

/**
 * CRS-005 and CRS-006 with two patients in one session. The two phantoms have the same geometry, and their
 * structures get the same ROI numbers, so anything kept for the wrong patient would fit the other one unnoticed.
 * What was pushed is read back from the repository. Writes to it, so it runs in the crs-exchange project.
 */

// Not PHANTOM-UNCOMPRESSED: rtstruct-exchange.spec.ts writes to that one and can run at the same time.
const A = 'PHANTOM-JPEGLS';
const B = 'PHANTOM-JPEG2000';
/** The phantom with doses; nothing is written for it here. */
const WITH_DOSE = 'PHANTOM-UNCOMPRESSED';
const orthanc = `http://127.0.0.1:${process.env.CONTOURLAB_ORTHANC_PORT ?? 8042}`;

interface PushedRoi { name: string; contours: number; meanX: number; imageUIDs: string[] }
interface Pushed { patientId: string; rois: PushedRoi[] }

async function find(request: APIRequestContext, level: string, query: Record<string, string>): Promise<string[]> {
  const response = await request.post(`${orthanc}/tools/find`, { data: { Level: level, Query: query } });
  expect(response.ok(), 'the repository answers').toBe(true);
  return (await response.json()) as string[];
}

const rtstructSeries = async (request: APIRequestContext) =>
  (await Promise.all([A, B].map((id) => find(request, 'Series', { Modality: 'RTSTRUCT', PatientID: id })))).flat();

type Tags = Record<string, unknown>;

/** The RTSTRUCTs of a patient as the repository holds them. */
async function pushedFor(request: APIRequestContext, patientId: string): Promise<Pushed[]> {
  const ids = await find(request, 'Instance', { Modality: 'RTSTRUCT', PatientID: patientId });
  return Promise.all(ids.map(async (id) => {
    const tags = (await (await request.get(`${orthanc}/instances/${id}/simplified-tags?ignore-length=3006-0050`)).json()) as Tags;
    const contours = tags.ROIContourSequence as Tags[];
    return {
      patientId: tags.PatientID as string,
      rois: (tags.StructureSetROISequence as Tags[]).map((roi) => {
        const own = (contours.find((entry) => entry.ReferencedROINumber === roi.ROINumber)?.ContourSequence ?? []) as Tags[];
        const xs = own.flatMap((contour) => (contour.ContourData as string).split('\\').map(Number).filter((_, i) => i % 3 === 0));
        return {
          name: roi.ROIName as string,
          contours: own.length,
          meanX: xs.reduce((sum, x) => sum + x, 0) / Math.max(xs.length, 1),
          imageUIDs: own.flatMap((contour) => (contour.ContourImageSequence as Tags[]).map((image) => image.ReferencedSOPInstanceUID as string)),
        };
      }),
    };
  }));
}

async function ctImageUIDs(request: APIRequestContext, patientId: string): Promise<string[]> {
  const ids = await find(request, 'Instance', { Modality: 'CT', PatientID: patientId });
  return Promise.all(ids.map(async (id) =>
    ((await (await request.get(`${orthanc}/instances/${id}/simplified-tags`)).json()) as Tags).SOPInstanceUID as string));
}

async function choosePatient(page: Page, patientId: string) {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('contourlab:open-patient-selector')));
  await page.getByPlaceholder(/Search patient/i).fill(patientId);
  await page.getByText(patientId).last().click();
}

async function openPatient(page: Page, patientId: string) {
  await choosePatient(page, patientId);
  await expect(page.getByText(patientId, { exact: true }).first()).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole('button', { name: '+ OAR' })
    .or(page.getByRole('button', { name: /^(Hide|Show) / })).first()).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText('The views do not show the images of this image set yet.')).toHaveCount(0);
}

async function addStructure(page: Page, name: string) {
  // The first structure and later ones are added with different buttons.
  await page.getByRole('button', { name: '+ OAR' }).or(page.getByRole('button', { name: 'Add structure to Organs at Risk' })).click();
  await page.getByPlaceholder(/e\.g\. PTV/).fill(name);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('button', { name: `Duplicate ${name}` })).toBeVisible();
}

/** A square on the axial view, `side` of its middle: -1 is the patient's right (negative x). */
async function corners(page: Page, side: -1 | 0 | 1): Promise<Array<[number, number]>> {
  const box = (await page.locator('[data-viewport-id="viewport-axial"]').boundingBox())!;
  const [x, y] = [box.x + box.width / 2 + side * 45, box.y + box.height / 2];
  return [[x - 20, y - 20], [x + 20, y - 20], [x + 20, y + 20], [x - 20, y + 20]];
}

async function drawSquare(page: Page, side: -1 | 0 | 1) {
  // Pressing the button of the tool in use puts it away, so choose another one first.
  await page.getByRole('button', { name: 'Select (V)' }).click();
  await page.getByRole('button', { name: 'Freehand (F)' }).click();
  const [first, ...rest] = await corners(page, side);
  await page.mouse.move(...first);
  await page.mouse.down();
  for (const corner of rest) await page.mouse.move(...corner, { steps: 6 });
  await page.mouse.up();
  // "Saved contour" gives way to the tool's hint after a moment; that it was saved is read from what is pushed.
  await expect(page.getByText(/^Drawing contour/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled();
}

async function push(page: Page) {
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.getByRole('button', { name: 'Push to repository', exact: true }).click();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible({ timeout: 30_000 });
}

test.describe.configure({ mode: 'serial' });

let before: string[] = [];

test.beforeEach(async ({ page, request }) => {
  before = await rtstructSeries(request);
  // Leaving a patient with unpushed changes asks first; these tests always go on.
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('/workspace');
});

test.afterEach(async ({ request }) => {
  for (const id of await rtstructSeries(request)) {
    if (!before.includes(id)) await request.delete(`${orthanc}/series/${id}`);
  }
});

test.describe('two patients in one session @links:CRS-005,CRS-006', () => {
  test('what is drawn, left unfinished, undone and pushed stays with its own patient @links:CRS-005 @testing:T1', async ({ page, request }) => {
    await openPatient(page, A);
    await addStructure(page, 'ORGAN A');
    await drawSquare(page, -1);

    // A polygon begun on A and left open.
    await page.getByRole('button', { name: 'Polygon (G)' }).click();
    for (const corner of await corners(page, -1)) await page.mouse.click(...corner);

    await openPatient(page, B);
    await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
    await addStructure(page, 'ORGAN B');
    await page.keyboard.press('Enter');
    await drawSquare(page, 1);

    // Back on A its work is shown again, and can be pushed.
    await openPatient(page, A);
    await expect(page.getByRole('button', { name: 'Duplicate ORGAN A' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Duplicate ORGAN B' })).toHaveCount(0);
    await push(page);
    await openPatient(page, B);
    await expect(page.getByRole('button', { name: 'Duplicate ORGAN B' })).toBeVisible();
    await push(page);

    for (const [patientId, name, side] of [[A, 'ORGAN A', -1], [B, 'ORGAN B', 1]] as const) {
      const pushed = await pushedFor(request, patientId);
      expect(pushed).toHaveLength(1);
      expect(pushed[0].patientId).toBe(patientId);
      expect(pushed[0].rois.map((roi) => [roi.name, roi.contours])).toEqual([[name, 1]]);
      expect(Math.sign(pushed[0].rois[0].meanX), `${name} is where it was drawn`).toBe(side);
      const images = await ctImageUIDs(request, patientId);
      expect(pushed[0].rois[0].imageUIDs.every((uid) => images.includes(uid)), `${name} lies on images of its patient`).toBe(true);
    }
  });

  test('undo after another version is loaded leaves that version as it is @links:CRS-006 @testing:T1', async ({ page, request }) => {
    await openPatient(page, A);
    await addStructure(page, 'ORGAN A');
    await drawSquare(page, -1);
    await push(page);
    await page.waitForTimeout(1_100);
    await drawSquare(page, 1);
    await push(page);
    expect((await pushedFor(request, A)).map((set) => set.rois[0].contours).sort()).toEqual([1, 2]);
    await drawSquare(page, 0);

    await page.getByRole('button', { name: /Choose image set and RTS/ }).click();
    await page.getByRole('button', { name: 'Refresh DICOM repository worklist' }).click();
    await page.getByTestId('rtstruct-entry').click();
    await page.getByRole('button', { name: /^Load version v1 of/ }).click();
    await expect(page.getByText('Synced', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
    await page.keyboard.press('ControlOrMeta+z');

    await addStructure(page, 'MARK');
    await push(page);
    const newest = (await pushedFor(request, A)).filter((set) => set.rois.some((roi) => roi.name === 'MARK'));
    expect(newest).toHaveLength(1);
    expect(newest[0].rois.find((roi) => roi.name === 'ORGAN A')?.contours, 'the first version holds one contour').toBe(1);
  });

  test('the patient chosen last is shown when the first one loads later @links:CRS-006 @testing:T1', async ({ page, request }) => {
    const [study] = await find(request, 'Study', { PatientID: A });
    const uid = ((await (await request.get(`${orthanc}/studies/${study}`)).json()) as { MainDicomTags: Tags }).MainDicomTags.StudyInstanceUID as string;
    await page.route(new RegExp(`${uid.replaceAll('.', '\\.')}/series/[^/]+/metadata`), async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 4_000));
      await route.continue();
    });
    await choosePatient(page, A);
    await page.waitForTimeout(300);
    await openPatient(page, B);
    await page.waitForTimeout(6_000);
    await expect(page.getByText(B, { exact: true }).first()).toBeVisible();
    await addStructure(page, 'ORGAN B');
    await push(page);
    expect(await pushedFor(request, B)).toHaveLength(1);
    expect(await pushedFor(request, A)).toHaveLength(0);
  });

  test('an edit made just before leaving a patient is in its local draft after a reload @links:CRS-005 @testing:T1', async ({ page }) => {
    await openPatient(page, A);
    await addStructure(page, 'ORGAN A');
    await choosePatient(page, B);
    await expect(page.getByRole('button', { name: '+ OAR' })).toBeVisible({ timeout: 45_000 });
    await page.waitForTimeout(1_500);
    await page.goto('/workspace');
    await openPatient(page, A);
    await expect(page.getByRole('button', { name: 'Duplicate ORGAN A' })).toBeVisible();
    await expect(page.getByText('Unsynced', { exact: true })).toBeVisible();
  });

  test('a dose still loading when the patient is left is not shown on the next one @links:CRS-006 @testing:T1', async ({ page }) => {
    await openPatient(page, WITH_DOSE);
    const doses = page.getByTestId('rtdose-entry');
    await page.getByRole('button', { name: /Choose image set and RTS/ }).click();
    await doses.filter({ has: page.getByText('Phantom plan dose', { exact: true }) }).click();
    let answered = false;
    await page.route(/\/instances\/[^/?]+$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      await route.continue();
      answered = true;
    });
    await page.getByRole('button', { name: 'Load dose Phantom plan dose', exact: true }).click();
    await openPatient(page, B);
    await expect.poll(() => answered, { timeout: 15_000 }).toBe(true);
    await page.waitForTimeout(2_000);
    await expect(page.getByTestId('dose-name')).toHaveCount(0);

    // Back on the first patient its doses can be loaded: none is still marked as loading.
    await page.unroute(/\/instances\/[^/?]+$/);
    await openPatient(page, WITH_DOSE);
    await page.getByRole('button', { name: /Choose image set and RTS/ }).click();
    await doses.filter({ has: page.getByText('Phantom plan dose', { exact: true }) }).click();
    await page.getByRole('button', { name: 'Load dose Phantom plan dose', exact: true }).click();
    await expect(page.getByTestId('dose-name')).toHaveText('Phantom plan dose', { timeout: 30_000 });
  });

  test('a patient opened with a double click on a slow machine shows its structure set @links:CRS-006 @testing:T1', async ({ page }) => {
    await openPatient(page, A);
    await addStructure(page, 'ORGAN A');
    await push(page);
    await page.waitForTimeout(1_000);
    await page.goto('/workspace');

    // Slow enough for the second click to land on what the closing browser uncovers.
    const devtools = await page.context().newCDPSession(page);
    await devtools.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await page.getByRole('button', { name: /Load patient/i }).click();
    await page.getByPlaceholder(/Search patient/i).fill(A);
    await page.getByText(A).first().dblclick();
    await expect(page.getByRole('button', { name: 'Duplicate ORGAN A' })).toBeVisible({ timeout: 45_000 });
  });
});
