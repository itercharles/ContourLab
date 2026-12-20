import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

/**
 * CRS-005: Clinicians shall push the active structure set to the DICOM repository.
 * CRS-006: Clinicians shall load an RTSTRUCT from the DICOM repository into the active workspace.
 * CRS-007: Clinicians shall compare a repository RTSTRUCT version with the active workspace or with its previous version.
 *
 * These tests write to the repository: every push files a new RTSTRUCT for the phantom series, and the panel loads
 * the newest RTSTRUCT of a series by default. They therefore run in their own Playwright project, after the `crs`
 * project and on one worker, and each test deletes the RTSTRUCT series it created. The phantom series is seeded
 * by `pnpm repo:seed` (the CI job does it before the tests start).
 */

const PATIENT_ID = 'PHANTOM-UNCOMPRESSED';
const STRUCTURE = 'CR076 OAR';

// Deleting is Orthanc's own REST interface; DICOMweb has no delete. The tests and the repository run on one machine.
const orthanc = `http://127.0.0.1:${process.env.CONTOURLAB_ORTHANC_PORT ?? 8042}`;

async function rtstructSeriesIds(request: APIRequestContext): Promise<string[]> {
  const response = await request.post(`${orthanc}/tools/find`, {
    data: { Level: 'Series', Query: { Modality: 'RTSTRUCT', PatientID: PATIENT_ID } },
  });
  expect(response.ok(), 'the repository answers a search for RTSTRUCT series').toBe(true);
  return (await response.json()) as string[];
}

async function loadPhantom(page: Page) {
  await page.goto('/workspace');
  await page.getByRole('button', { name: /Load patient/i }).click();
  await page.getByPlaceholder(/Search patient/i).fill(PATIENT_ID);
  await page.getByText(PATIENT_ID).first().dblclick();
  // Loaded: the structure panel offers to add a first structure, or lists the structures the repository held.
  await expect(
    page.getByRole('button', { name: '+ OAR' }).or(page.getByRole('button', { name: new RegExp(`^(Hide|Show) ${STRUCTURE}`) }).first())
  ).toBeVisible({ timeout: 45_000 });
}

async function openRepositoryPanel(page: Page) {
  const refresh = page.getByRole('button', { name: 'Refresh DICOM repository worklist' });
  // Opening the selector is idempotent. On CI it was found closed at the next click (CR-092), so check and repeat.
  await expect(async () => {
    await page.getByRole('button', { name: /Choose image set and RTS/ }).click({ timeout: 5_000 });
    await expect(refresh).toBeInViewport({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await refresh.click();
}

async function pushChanges(page: Page) {
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.getByRole('button', { name: 'Push to repository', exact: true }).click();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible({ timeout: 30_000 });
}

async function addFirstStructure(page: Page) {
  await page.getByRole('button', { name: '+ OAR' }).click();
  await page.getByPlaceholder(/e\.g\. PTV/).fill(STRUCTURE);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Unsynced', { exact: true })).toBeVisible();
}

/** Two versions in the repository: one structure, then the same structure and a copy of it. */
async function pushTwoVersions(page: Page) {
  await loadPhantom(page);
  await addFirstStructure(page);
  await pushChanges(page);
  // A version is dated to the second, and which of two versions dated alike is the newer is not defined.
  await page.waitForTimeout(1_100);
  await page.getByRole('button', { name: `Duplicate ${STRUCTURE}` }).click();
  await expect(page.getByText('Unsynced', { exact: true })).toBeVisible();
  await pushChanges(page);
}

test.describe.configure({ mode: 'serial' });

let before: string[] = [];

test.beforeEach(async ({ request }) => {
  before = await rtstructSeriesIds(request);
});

test.afterEach(async ({ request }) => {
  for (const id of await rtstructSeriesIds(request)) {
    if (!before.includes(id)) await request.delete(`${orthanc}/series/${id}`);
  }
});

test.describe('RTSTRUCT exchange with the repository @links:CRS-005,CRS-006,CRS-007', () => {
  test('@links:CRS-005 @testing:T1 saving unsynchronized changes pushes an RTSTRUCT to the repository and clears the unsynchronized state', async ({
    page,
    request,
  }) => {
    await loadPhantom(page);
    await addFirstStructure(page);
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeEnabled();

    await page.getByRole('button', { name: 'Save changes' }).click();
    // The patient, image series and structure set the file will be filed under are shown for checking before it is sent.
    await expect(page.getByText('Push to the repository?')).toBeVisible();
    await expect(page.getByText(PATIENT_ID).first()).toBeVisible();
    await page.getByRole('button', { name: 'Push to repository', exact: true }).click();

    await expect(page.getByText('Synced', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect((await rtstructSeriesIds(request)).length, 'one RTSTRUCT was added to the repository').toBe(before.length + 1);
  });

  test('@links:CRS-006 @testing:T1 an RTSTRUCT in the repository loads into the workspace with its structures', async ({
    page,
  }) => {
    await pushTwoVersions(page);

    // A new session: nothing of the structure set is left in the workspace but what the repository holds.
    await loadPhantom(page);
    await openRepositoryPanel(page);
    await expect(page.getByTestId('rtstruct-entry')).toHaveAttribute('aria-label', /in workspace/);
    // The newest version holds the structure and its copy (the eye button reads Hide or Show, by visibility).
    await expect(page.getByRole('button', { name: new RegExp(`^(Hide|Show) ${STRUCTURE}`) })).toHaveCount(2);
    await expect(page.getByRole('button', { name: `Duplicate ${STRUCTURE}_copy` })).toBeVisible();
  });

  test('@links:CRS-007 @testing:T1 a repository version is compared with the workspace and with the version before it', async ({
    page,
  }) => {
    await pushTwoVersions(page);
    await openRepositoryPanel(page);

    // The workspace holds what was just pushed, so it differs from the newest version in nothing.
    await page.getByTestId('rtstruct-entry').click();
    await page.getByRole('button', { name: 'Compare with workspace', exact: true }).click();
    await expect(page.getByText('RTSS Compare')).toBeVisible();
    await expect(page.getByText('No ROI volume or slice-count differences detected.')).toBeVisible();

    // The second save added a copy of the structure to the first version's.
    await page.getByRole('button', { name: 'Compare previous version', exact: true }).click();
    await expect(page.getByText(/vs previous version/)).toBeVisible();
    await expect(page.getByText('+1 / -0 / Δ0')).toBeVisible();
  });
});
