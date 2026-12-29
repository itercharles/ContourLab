/**
 * Real DICOM through the real pipeline: repository -> DICOMweb -> loader -> codec -> Cornerstone
 * -> WebGL -> viewport.
 *
 * Every other spec mocks DICOMweb or injects store state, so none decodes pixel data. This one
 * loads the synthetic phantom series (apps/client/e2e/fixtures/dicom, one per transfer syntax)
 * from a real Orthanc and checks that the three planar views actually show an image. Seed the
 * repository first with `pnpm repo:seed` (CI does it after `pnpm repo:up`).
 *
 * Not covered: HTJ2K (OpenJPH) - no encoder was available to make a fixture.
 */

import { test, expect, type Page } from '@playwright/test';

const VIEWPORTS = ['viewport-axial', 'viewport-sagittal', 'viewport-coronal'] as const;

const SERIES = [
  { variant: 'uncompressed', syntax: 'Explicit VR Little Endian (no codec)' },
  { variant: 'jpeg2000', syntax: 'JPEG 2000 lossless (OpenJPEG)' },
  { variant: 'jpegls', syntax: 'JPEG-LS lossless (CharLS)' },
  { variant: 'jpeg-baseline', syntax: 'JPEG baseline 8-bit (libjpeg-turbo)' },
] as const;

interface ImageStats {
  nonBlackFraction: number;
  meanLevel: number;
}

async function loadPhantom(page: Page, variant: string) {
  await page.goto('/workspace');
  await page.getByRole('button', { name: /Load patient/i }).click();
  await page.getByPlaceholder(/Search patient/i).fill(`PHANTOM-${variant.toUpperCase()}`);
  await page.getByText(`PHANTOM-${variant.toUpperCase()}`).first().dblclick();
}

async function viewportStats(page: Page, viewportId: string): Promise<ImageStats> {
  const png = await page.locator(`[data-viewport-id="${viewportId}"]`).screenshot();
  return page.evaluate(async (base64) => {
    const blob = await (await fetch(`data:image/png;base64,${base64}`)).blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let nonBlack = 0;
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) {
      const v = Math.max(data[i], data[i + 1], data[i + 2]);
      sum += v;
      if (v > 20) nonBlack += 1;
    }
    const pixels = data.length / 4;
    return { nonBlackFraction: nonBlack / pixels, meanLevel: sum / pixels };
  }, png.toString('base64'));
}

// An empty view scores about 0.001 non-black; the phantom's sparsest view (coronal) scores about 0.07.
async function expectImage(page: Page, viewportId: string, timeout = 45_000) {
  await expect
    .poll(async () => (await viewportStats(page, viewportId)).nonBlackFraction, {
      message: `${viewportId} shows no image`,
      timeout,
    })
    .toBeGreaterThan(0.03);
}

test.describe('Opening one patient after another', () => {
  test('a patient opened again after its images were released shows the same image @links:SRS-073 @testing:T10', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const metadataReads: string[] = [];
    page.on('request', (request) => {
      if (/\/series\/[^/]+\/metadata/.test(request.url())) metadataReads.push(request.url().split('/series/')[1].split('/')[0]);
    });
    const change = async (to: string) => {
      await page.getByTitle('Switch patient').click();
      await page.getByPlaceholder(/Search patient/i).fill(`PHANTOM-${to}`);
      await page.getByText(`PHANTOM-${to}`).last().dblclick();
      for (const id of VIEWPORTS) await expectImage(page, id);
    };
    await loadPhantom(page, 'uncompressed');
    for (const id of VIEWPORTS) await expectImage(page, id);
    const before = await viewportStats(page, 'viewport-axial');
    const ofFirst = metadataReads[0];
    await change('JPEGLS');
    await change('UNCOMPRESSED');

    // Read twice: the images were given back in between.
    await expect.poll(() => metadataReads.filter((uid) => uid === ofFirst).length).toBeGreaterThanOrEqual(2);
    await expect.poll(async () => Math.abs((await viewportStats(page, 'viewport-axial')).meanLevel - before.meanLevel)).toBeLessThan(2);
    expect(errors).toEqual([]);
  });
});

test.describe('Real DICOM series render in the planar views', () => {
  for (const { variant, syntax } of SERIES) {
    test(`${syntax} series loads and every planar view shows an image @links:SYS-001,SYS-002 @testing:T4`, async ({
      page,
    }) => {
      await loadPhantom(page, variant);
      for (const id of VIEWPORTS) {
        await expectImage(page, id);
      }
    });
  }

  // The three lossless syntaxes carry identical pixel values, so the codecs must give the same picture.
  test('JPEG 2000 and JPEG-LS lossless series display the same axial image as uncompressed @links:SYS-001 @testing:T5', async ({
    page,
  }) => {
    const shown: Record<string, ImageStats> = {};
    for (const variant of ['uncompressed', 'jpeg2000', 'jpegls']) {
      await loadPhantom(page, variant);
      await expectImage(page, 'viewport-axial');
      shown[variant] = await viewportStats(page, 'viewport-axial');
    }
    for (const variant of ['jpeg2000', 'jpegls']) {
      expect(shown[variant].nonBlackFraction).toBeCloseTo(shown['uncompressed'].nonBlackFraction, 2);
      expect(Math.abs(shown[variant].meanLevel - shown['uncompressed'].meanLevel)).toBeLessThan(1);
    }
  });
});

test.describe('Maximize and restore a viewport (issue #164)', () => {
  test('@links:SRS-019 @testing:T3 maximizing the axial view fills the image area with the image', async ({ page }) => {
    await loadPhantom(page, 'uncompressed');
    await expectImage(page, 'viewport-axial');

    await page.locator('[data-viewport-id="viewport-axial"]').click({ button: 'right' });
    await page.getByRole('button', { name: 'Maximize View' }).click();

    await expect
      .poll(async () => (await page.locator('[data-viewport-id="viewport-axial"]').boundingBox())?.width ?? 0, {
        message: 'maximized axial panel has no width',
        timeout: 10_000,
      })
      .toBeGreaterThan(300);
    await expectImage(page, 'viewport-axial', 10_000);
  });

  test('@links:SYS-002 @testing:T5 restoring the layout shows the image in all three planar views again', async ({ page }) => {
    await loadPhantom(page, 'uncompressed');
    await expectImage(page, 'viewport-axial');

    await page.locator('[data-viewport-id="viewport-axial"]').click({ button: 'right' });
    await page.getByRole('button', { name: 'Maximize View' }).click();
    await page.keyboard.press('Escape');

    for (const id of VIEWPORTS) {
      await expectImage(page, id, 10_000);
    }
  });
});

// The phantom's anatomy is fixed in patient coordinates: a marker at the patient's left and
// anterior, the spine at the posterior, a dense disc at the superior end. Each patient position
// stores it with its own orientation. The R/L/A/P/S/I markers are read from the DOM and compared
// with where that anatomy is actually drawn, so a wrong letter fails the test.
interface ViewReading {
  labels: Record<string, string | null>;
  /** Share of the view's width/height, 0 to 1, for the saturated (bone-like) pixels. */
  upperMeanX: number;
  lowerMeanX: number;
  meanY: number;
  upperCount: number;
  lowerCount: number;
}

async function readView(page: Page, viewportId: string): Promise<ViewReading> {
  const view = page.locator(`[data-viewport-id="${viewportId}"]`);
  const png = await view.screenshot();
  const labels = await view
    .locator('xpath=..')
    .locator('[data-orientation]')
    .evaluateAll((els) =>
      Object.fromEntries(els.map((el) => [(el as HTMLElement).dataset['orientation'] ?? '', el.textContent]))
    );
  const points = await page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const found: Array<[number, number]> = [];
    // Saturated grey only: the marker letters are amber, so they are not counted.
    for (let y = 0; y < canvas.height; y += 1) {
      for (let x = 0; x < canvas.width; x += 1) {
        const k = (y * canvas.width + x) * 4;
        if (data[k] > 235 && Math.abs(data[k] - data[k + 1]) < 8 && Math.abs(data[k] - data[k + 2]) < 8) {
          found.push([x, y]);
        }
      }
    }
    return { width: canvas.width, height: canvas.height, found };
  }, png.toString('base64'));

  const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
  const upper = points.found.filter(([, y]) => y < points.height * 0.45);
  const lower = points.found.filter(([, y]) => y >= points.height * 0.5);
  return {
    labels,
    upperMeanX: mean(upper.map(([x]) => x)) / points.width,
    lowerMeanX: mean(lower.map(([x]) => x)) / points.width,
    meanY: mean(points.found.map(([, y]) => y)) / points.height,
    upperCount: upper.length,
    lowerCount: lower.length,
  };
}

test.describe('Orientation markers agree with the image for every patient position', () => {
  const POSITIONS = [
    { variant: 'uncompressed', position: 'HFS', name: 'head-first supine' },
    { variant: 'hfp', position: 'HFP', name: 'head-first prone' },
    { variant: 'ffs', position: 'FFS', name: 'feet-first supine' },
    { variant: 'ffp', position: 'FFP', name: 'feet-first prone' },
  ] as const;

  for (const { variant, position, name } of POSITIONS) {
    test(`${name} (${position}): markers and patient position match what is drawn @links:SYS-002 @testing:T6`, async ({
      page,
    }) => {
      await loadPhantom(page, variant);
      for (const id of VIEWPORTS) {
        await expectImage(page, id);
      }
      // The markers are drawn from the camera on the render after the volume arrives.
      await expect(page.locator('[data-orientation="position"]').first()).toHaveText(position);

      // Axial: the marker at the patient's left and anterior is in the upper half and on the
      // right of the picture, so the top edge is anterior and the right edge is the patient's left.
      const axial = await readView(page, 'viewport-axial');
      expect(axial.labels).toMatchObject({ top: 'A', bottom: 'P', left: 'R', right: 'L', position });
      expect(axial.upperCount).toBeGreaterThan(20);
      expect(axial.upperMeanX).toBeGreaterThan(0.55);

      // Coronal: the dense disc at the superior end is in the upper half, and nothing else is bright.
      const coronal = await readView(page, 'viewport-coronal');
      expect(coronal.labels).toMatchObject({ top: 'S', bottom: 'I', left: 'R', right: 'L' });
      expect(coronal.meanY).toBeLessThan(0.5);

      // Sagittal: the spine (posterior) is on the right half of the lower picture, so the right
      // edge is posterior and the top edge is superior.
      const sagittal = await readView(page, 'viewport-sagittal');
      expect(sagittal.labels).toMatchObject({ top: 'S', bottom: 'I', left: 'A', right: 'P' });
      expect(sagittal.lowerCount).toBeGreaterThan(20);
      expect(sagittal.lowerMeanX).toBeGreaterThan(0.55);
    });
  }
});


/** Adds a HOT structure inside the 3 Gy sphere and a MID one at the 2 Gy centre, then loads the phantom plan dose. */
/** Saves the protocol 'Phantom check': HOT gets at least 2.9 Gy on average (3 Gy given), MID at most 1.5 Gy (exceeded). */
async function seedPhantomProtocol(page: Page) {
  await page.addInitScript(() => {
    const goal = (id: string, structureName: string, kind: string, comparison: string, value: number) =>
      ({ id, structureName, kind, comparison, limit: { value, unit: 'Gy' } });
    localStorage.setItem('contourlab.dose.protocols', JSON.stringify({
      version: 1,
      protocols: [{ name: 'Phantom check', savedAt: '2026-12-12T00:00:00Z', goals: [goal('a', 'hot', 'mean', 'at-least', 2.9), goal('b', 'MID', 'max', 'at-most', 1.5)] }],
    }));
  });
}

/** The Plan stage: statistics, goals and beams below the views, and the DVH in the fourth view. */
async function openPlanStage(page: Page) {
  await page.getByRole('tab', { name: '03 Plan' }).click();
  return page.getByTestId('plan-stage');
}

async function loadPhantomPlanDose(page: Page) {
  // Two structures on the loaded phantom: one inside the uniform 3 Gy sphere of the phantom dose
  // (scripts/dev/make_phantom_dose.py), and one at the grid centre, where the dose is 2 Gy.
  await page.waitForFunction(() => !!(window as unknown as Record<string, unknown>)['__contourlab_stores']);
  await page.evaluate(() => {
    const stores = (window as unknown as Record<string, unknown>)['__contourlab_stores'] as {
      structureStore: { getState: () => { addStructureSet: (s: unknown) => void; setActiveStructureSet: (id: string) => void } };
      volumeStore: { getState: () => { activeSeriesUID: string } };
    };
    const seriesUID = stores.volumeStore.getState().activeSeriesUID;
    const circle = (cx: number, cy: number, r: number, z: number) => {
      const points: number[] = [];
      for (let a = 0; a < 32; a += 1) points.push(cx + r * Math.cos((a / 32) * 2 * Math.PI), cy + r * Math.sin((a / 32) * 2 * Math.PI), z);
      return { slicePosition: z, isClosed: true, points: new Float32Array(points) };
    };
    const structure = (id: string, name: string, color: number[], cx: number, cy: number, r: number) => ({
      id, name, type: 'OAR', color, isVisible: true, contours: [15, 18].map((z) => circle(cx, cy, r, z)),
    });
    stores.structureStore.getState().addStructureSet({
      id: 'dose-e2e', label: 'Dose e2e', referencedSeriesUID: seriesUID, version: 1,
      structures: [structure('hot', 'HOT', [255, 0, 0], 30, -25, 4), structure('mid', 'MID', [0, 200, 0], 0, 0, 4)],
    });
    stores.structureStore.getState().setActiveStructureSet('dose-e2e');
  });

  await page.getByRole('button', { name: 'Choose image set and RTSS' }).click();
  const doseList = page.getByTestId('repo-tree');
  await expect(doseList.getByTestId('rtdose-entry')).toHaveCount(4, { timeout: 30_000 });
  await doseList.getByTestId('rtdose-entry').filter({ has: page.getByText('Phantom plan dose', { exact: true }) }).click();
  await page.getByRole('button', { name: 'Load dose Phantom plan dose', exact: true }).click();

  await expect(doseList.getByTestId('rtdose-entry').filter({ has: page.getByText('Phantom plan dose', { exact: true }) })).toHaveAttribute('aria-label', /, loaded/, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Close selector' }).click();

}

test.describe('Dose review on the phantom (CR-064)', () => {
  test('@links:CRS-016 @testing:T1 a plan dose from the repository is shown on the images with the DVH and statistics of each structure', async ({ page }) => {
    await loadPhantom(page, 'uncompressed');
    for (const id of VIEWPORTS) await expectImage(page, id);

    await loadPhantomPlanDose(page);

    const panel = page.getByTestId('dose-panel');
    await expect(panel.getByTestId('dose-summary')).toContainText('PLAN', { timeout: 30_000 });
    await expect(panel.getByTestId('dose-summary')).toContainText('Gy');

    // On the images: wash and isodose lines in every planar view, and one legend for all of them in the dose panel.
    await expect(panel.getByTestId('dose-legend')).toContainText('Isodose (Gy)');
    await expect(page.getByTestId('dose-legend')).toHaveCount(1);
    for (const id of VIEWPORTS) {
      const view = page.locator(`[data-viewport-id="${id}"]`).locator('..');
      await expect
        .poll(async () => view.locator('[data-testid="isodose-line"]').evaluateAll((paths) => paths.filter((p) => (p.getAttribute('d') ?? '') !== '').length))
        .toBeGreaterThan(0);
    }

    // DVH statistics of each structure.
    const evaluation = await openPlanStage(page);
    const hot = evaluation.locator('[data-testid="dvh-view-row"][data-structure="HOT"]');
    const mid = evaluation.locator('[data-testid="dvh-view-row"][data-structure="MID"]');
    await expect(evaluation.getByTestId('dvh-view-table')).toContainText('Mean (Gy)');
    await expect(hot.locator('[data-stat="Mean"]')).toHaveText('3.00', { timeout: 30_000 });
    await expect(hot.locator('[data-stat="D95"]')).toHaveText('3.00');
    await expect(mid.locator('[data-stat="Mean"]')).toBeVisible({ timeout: 30_000 });
    const midMean = Number(await mid.locator('[data-stat="Mean"]').textContent());
    expect(Math.abs(midMean - 2)).toBeLessThan(0.05);

    // And the DVH plot in the fourth viewport, which the stage turned to it.
    await expect(page.getByTestId('dvh-curve')).toHaveCount(2);
    // The structure list beside it is the only one: the plot has the width of the view.
    await expect(page.getByTestId('dvh-plot').getByRole('table')).toHaveCount(0);
    await expect(page.getByTestId('dvh-notes')).toHaveCount(0);

    // The eye in the structure list takes the curve and the statistics off and puts them back.
    await page.getByRole('button', { name: 'Hide HOT', exact: true }).click();
    await expect(page.getByTestId('dvh-curve')).toHaveCount(1);
    await expect(hot).toHaveCount(0);
    await page.getByRole('button', { name: 'Show HOT', exact: true }).click();
    await expect(page.getByTestId('dvh-curve')).toHaveCount(2);

    // Without the dose the DVH view stays and offers the doses of the study.
    await panel.getByRole('button', { name: 'Unload', exact: true }).click();
    await page.getByTestId('dvh-no-dose').getByRole('button', { name: 'Load dose Phantom plan dose', exact: true }).click();
    await expect(page.getByTestId('dvh-curve')).toHaveCount(2, { timeout: 30_000 });
  });

  test('@links:CRS-016 @testing:T2 a saved protocol applied to the plan dose shows which goals pass and which fail', async ({ page }) => {
    await seedPhantomProtocol(page);
    await loadPhantom(page, 'uncompressed');
    for (const id of VIEWPORTS) await expectImage(page, id);
    await loadPhantomPlanDose(page);

    const goals = (await openPlanStage(page)).getByTestId('clinical-goals');
    await goals.getByLabel('Protocol', { exact: true }).selectOption('Phantom check');
    await goals.getByRole('button', { name: 'Apply' }).click();
    // No structure is selected for the DVH plot: the goals have their DVHs computed themselves.
    const hot = goals.locator('[data-testid="goal-row"][data-structure="hot"]');
    const mid = goals.locator('[data-testid="goal-row"][data-structure="MID"]');
    await expect(hot).toContainText('3.00 Gy', { timeout: 30_000 });
    await expect(hot.getByTestId('goal-verdict')).toHaveText('Pass');
    await expect(mid.getByTestId('goal-verdict')).toHaveText('Fail', { timeout: 30_000 });
  });

  test('@links:CRS-016 @testing:T3 the plan behind the dose is shown with its prescription and beams, and its prescription becomes the reference dose', async ({ page }) => {
    await loadPhantom(page, 'uncompressed');
    for (const id of VIEWPORTS) await expectImage(page, id);
    await loadPhantomPlanDose(page);

    const panel = page.getByTestId('dose-panel');
    const plan = panel.getByTestId('plan-summary');
    // Values from scripts/dev/make_phantom_plan.py.
    await expect(plan.getByTestId('plan-identity')).toHaveText('PhantomPlan · Phantom plan', { timeout: 30_000 });
    await expect(plan).toContainText('Intent CURATIVE');
    await expect(plan.getByTestId('plan-status-warning')).toHaveCount(0);
    await expect(plan.getByTestId('plan-target')).toContainText('HOT');
    await expect(plan.getByTestId('plan-target')).toContainText('3.00 Gy');
    await expect(plan.getByTestId('plan-fractions')).toHaveText('Fraction group 1: 2 fractions');
    const evaluation = await openPlanStage(page);
    await evaluation.getByRole('button', { name: 'Beams', exact: true }).click();
    const beam = (name: string) => evaluation.locator(`[data-testid="plan-beam"][data-beam="${name}"]`);
    await expect(evaluation.getByTestId('plan-beam')).toHaveCount(4);
    await expect(beam('G0')).toContainText('PHOTON 6 MV');
    await expect(beam('G0')).toContainText('100.0');
    await expect(beam('G90')).toContainText('PHOTON 10 MV');
    await expect(beam('G90')).toContainText('10.0°');
    await expect(beam('G90')).toContainText('120.5');
    await expect(beam('Arc1')).toContainText('181.0° → 179.0° CW');
    await expect(beam('Arc1')).toContainText('250.0');
    await expect(beam('Setup AP').getByTestId('plan-beam-badge')).toHaveText('Setup');

    await plan.getByRole('button', { name: 'Use HOT prescription as reference dose' }).click();
    await expect(panel.getByLabel('Reference (Gy)')).toHaveValue('3');
    await expect(panel.getByTestId('reference-source')).toHaveText('from PhantomPlan, HOT');
    // The taken reference drives the readouts like a typed one: HOT sits in the uniform 3 Gy sphere.
    await evaluation.getByRole('button', { name: 'Evaluation', exact: true }).click();
    await expect(evaluation.getByTestId('dvh-view-table')).toContainText('Mean (%)');
    await expect(evaluation.locator('[data-structure="HOT"] [data-stat="Mean"]')).toHaveText('100.0', { timeout: 30_000 });
  });

  test('@links:SRS-019 @testing:T4 the 3D view and the DVH view are maximized and restored from the right-click menu', async ({ page }) => {
    await loadPhantom(page, 'uncompressed');
    for (const id of VIEWPORTS) await expectImage(page, id);
    await loadPhantomPlanDose(page);
    const axial = page.locator('[data-viewport-id="viewport-axial"]');

    for (const mode of ['3D', 'DVH']) {
      await page.getByRole('button', { name: mode, exact: true }).click();
      const view = mode === '3D' ? page.getByLabel('3D viewport') : page.getByTestId('dvh-plot');
      const smallWidth = (await view.boundingBox())?.width ?? 0;
      expect(smallWidth).toBeGreaterThan(0);

      await view.click({ button: 'right' });
      await page.getByRole('button', { name: 'Maximize View' }).click();
      await expect(axial).toBeHidden();
      await expect.poll(async () => (await view.boundingBox())?.width ?? 0).toBeGreaterThan(smallWidth * 1.8);

      await view.click({ button: 'right' });
      await page.getByRole('button', { name: 'Restore View' }).click();
      for (const id of VIEWPORTS) await expectImage(page, id, 10_000);
    }
  });

  test('@links:SYS-014 @testing:T5 the 3D view shows the surface of the isodose level chosen', async ({ page }) => {
    await loadPhantom(page, 'uncompressed');
    for (const id of VIEWPORTS) await expectImage(page, id);
    await loadPhantomPlanDose(page);
    const orange = async () => {
      const png = await page.getByLabel('3D viewport').screenshot();
      return page.evaluate(async (base64) => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
        const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
        ctx.drawImage(bitmap, 0, 0);
        const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
        let count = 0;
        // #ff9500 at any brightness: green a little over half of red, hardly any blue.
        for (let i = 0; i < data.length; i += 4) if (data[i] > 40 && Math.abs(data[i + 1] / data[i] - 0.58) < 0.12 && data[i + 2] < data[i] * 0.25) count += 1;
        return count;
      }, png.toString('base64'));
    };
    const choose = async (name: string | RegExp) => {
      await page.getByLabel('3D viewport').click({ button: 'right' });
      await page.getByRole('button', { name, exact: true }).click({ timeout: 30_000 });
    };
    await choose('Off');
    const before = await orange();
    await choose(/^80% /);
    await expect.poll(orange).toBeGreaterThan(before + 200);
    await choose('None');
    await expect.poll(orange).toBeLessThan(before + 50);
  });

  test("@links:SYS-030 @testing:T1 @testing:T2 @testing:T3 the beam's eye view steps through the segments and control points of the phantom plan", async ({ page }) => {
    await loadPhantom(page, 'uncompressed');
    for (const id of VIEWPORTS) await expectImage(page, id);
    await loadPhantomPlanDose(page);
    await page.getByRole('button', { name: 'BEV', exact: true }).click();
    await (await openPlanStage(page)).getByRole('button', { name: 'Beams', exact: true }).click();

    // Values from scripts/dev/make_phantom_plan.py: G0 has two segments of 40 and 60 MU.
    const view = page.getByTestId('bev');
    const text = view.getByTestId('bev-text');
    const steps = page.getByTestId('beam-steps').getByRole('button');
    const shape = () => view.getByTestId('bev-aperture').getAttribute('d');
    await expect(text).toContainText('Segment 1 / 2', { timeout: 30_000 });
    await expect(text).toContainText('G0');
    await expect(steps).toHaveText(['10.0°40.040.0', '20.0°60.0100.0']);
    const first = await shape();
    await view.hover();
    await page.mouse.wheel(0, 100);
    await expect(text).toContainText('Segment 2 / 2');
    expect(await shape()).not.toBe(first);

    // The images behind the field: a radiograph that is not black, the structures shown and the patient's sides.
    const greyShare = () => view.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
      const data = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data ?? new Uint8ClampedArray(4);
      let lit = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] > 30) lit += 1;
      return lit / (data.length / 4);
    });
    await expect.poll(greyShare).toBeGreaterThan(0.05);
    const edge = (side: string) => view.locator(`[data-edge="${side}"]`);
    await expect(edge('right')).toHaveText('L');
    await expect(edge('top')).toHaveText('S');
    await expect(view.getByTestId('bev-structure')).toHaveCount(2);
    await page.getByRole('button', { name: 'Hide HOT', exact: true }).click();
    await expect(view.getByTestId('bev-structure')).toHaveCount(1);

    // The arc: five control points, 250 MU, collimator 30.
    await page.getByTestId('plan-beams').getByRole('button', { name: /^Arc1/ }).click();
    await expect(text).toContainText('Control point 1 / 5');
    await expect(steps).toHaveText(['1181.0°62.562.5', '2270.0°62.5125.0', '30.0°62.5187.5', '490.0°62.5250.0', '5179.0°0.0250.0']);
    await steps.nth(3).click();
    await expect(text).toContainText('G 90.0° C 30.0°');
    // From the patient's left the back is at the right.
    await expect(edge('right')).toHaveText('P');
  });

  test('@links:SYS-028 @testing:T6 @testing:T7 the beams of the phantom plan are drawn on the side the orientation markers name', async ({ page }) => {
    await loadPhantom(page, 'uncompressed');
    for (const id of VIEWPORTS) await expectImage(page, id);
    await loadPhantomPlanDose(page);
    await expect(page.getByTestId('plan-identity')).toHaveText('PhantomPlan · Phantom plan', { timeout: 30_000 });

    const axial = page.locator('[data-viewport-id="viewport-axial"]').locator('..');
    const box = await axial.boundingBox();
    if (!box) throw new Error('no axial view');
    const centreX = box.x + box.width / 2;
    const centreY = box.y + box.height / 2;
    const labelCentre = async (name: string) => {
      const label = axial.locator(`[data-testid="beam-label"][data-beam="${name}"]`);
      await expect(label).toHaveCount(1, { timeout: 30_000 });
      const b = await label.boundingBox();
      if (!b) throw new Error(`no label ${name}`);
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    const marker = async (edge: string) => (await axial.locator(`[data-orientation="${edge}"]`).textContent())?.trim();

    // HFS gantry 90 enters from the patient's left: its label lies on the half the L marker names.
    const g90 = await labelCentre('G90');
    const leftOrRight = g90.x > centreX ? 'right' : 'left';
    expect(await marker(leftOrRight)).toBe('L');
    // Gantry 0 enters anteriorly.
    const g0 = await labelCentre('G0');
    expect(await marker(g0.y < centreY ? 'top' : 'bottom')).toBe('A');
    // The arc's start (181) and stop (179) labels lie on the posterior half; the setup beam is not drawn.
    const start = await labelCentre('Arc1 start');
    expect(await marker(start.y < centreY ? 'top' : 'bottom')).toBe('P');
    await expect(axial.locator('[data-testid="beam-label"][data-beam="Setup AP"]')).toHaveCount(0);
    // The isocenter slice is shown, so the in-plane axes are solid.
    await expect(axial.locator('[data-testid="beam-axis"][data-beam="G90"]')).toHaveAttribute('data-in-plane', 'true');

    // The 3D view, seen from the front: gantry 90 comes from the side its L marker names, gantry 0 toward the viewer.
    // A letter of the markers turns the view; then the menu does.
    const gizmo = page.getByRole('group', { name: 'Patient orientation (3D)' });
    const centred = async () => gizmo.locator('[data-orientation][x="0"][y="0"]').getAttribute('data-orientation');
    await gizmo.locator('[data-orientation="L"]').click();
    await expect.poll(centred).toBe('L');
    // A click gives the view the focus; then an arrow key turns it, and so does a drag.
    const markerX = async (letter: string) => Number(await gizmo.locator(`[data-orientation="${letter}"]`).first().getAttribute('x'));
    await page.getByLabel('3D viewport').click({ position: { x: 200, y: 40 } });
    await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => Math.abs(await markerX('L'))).toBeGreaterThan(3);
    const turned = await markerX('L');
    const view = await page.getByLabel('3D viewport').boundingBox();
    if (!view) throw new Error('no 3D view');
    await page.mouse.move(view.x + 200, view.y + 60);
    await page.mouse.down();
    await page.mouse.move(view.x + 260, view.y + 60, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => Math.abs((await markerX('L')) - turned)).toBeGreaterThan(1);
    await page.getByLabel('3D viewport').click({ button: 'right' });
    // The whole menu is inside the window, also opened from the lower half.
    const last = await page.getByRole('button', { name: 'Refresh 3D' }).boundingBox();
    expect((last?.y ?? Infinity) + (last?.height ?? 0)).toBeLessThanOrEqual(page.viewportSize()?.height ?? 0);
    await page.getByRole('button', { name: 'View from anterior' }).click();
    await expect.poll(centred).toBe('A');
    const beams = page.getByRole('group', { name: 'Beams (3D)' });
    const line = async (name: string) => {
      const g = beams.locator(`[data-beam="${name}"] line`);
      const at = async (key: string) => Number(await g.getAttribute(key));
      return { dx: (await at('x1')) - (await at('x2')), dy: (await at('y1')) - (await at('y2')) };
    };
    const leftSign = Math.sign(Number(await gizmo.locator('[data-orientation="L"]').first().getAttribute('x')));
    await expect.poll(async () => Math.sign((await line('G90')).dx)).toBe(leftSign);
    const lateral = await line('G90');
    expect(Math.abs(lateral.dx)).toBeGreaterThan(5 * Math.abs(lateral.dy));
    await expect(beams.locator('[data-beam="Setup AP"]')).toHaveCount(0);

    // Hiding the beams removes them from every view.
    await page.getByLabel('Show beams on the views').uncheck();
    await expect(page.getByTestId('beam-axis')).toHaveCount(0);
    await expect(beams).toHaveCount(0);
  });
});

/** Chooses another phantom dose as the second dose, from the repository panel. */
async function useSecondDose(page: Page, label: string) {
  await page.getByRole('button', { name: 'Choose image set and RTSS' }).click();
  const doseList = page.getByTestId('repo-tree');
  await doseList.getByTestId('rtdose-entry').filter({ has: page.getByText(label, { exact: true }) }).click();
  await page.getByRole('button', { name: `Use dose ${label} as second dose`, exact: true }).click();
  await expect(doseList.getByTestId('rtdose-entry').filter({ has: page.getByText(label, { exact: true }) })).toHaveAttribute('aria-label', /, second dose/, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Close selector' }).click();
}

test.describe('Two doses on the phantom (CR-071)', () => {
  const REVERSED = 'Phantom plan dose (reversed grid)';

  test('@links:CRS-017 @testing:T1 the second dose differs from the first by nothing where both are the same dose on different grids', async ({ page }) => {
    await loadPhantom(page, 'uncompressed');
    for (const id of VIEWPORTS) await expectImage(page, id);
    await loadPhantomPlanDose(page);
    await useSecondDose(page, REVERSED);

    const panel = page.getByTestId('dose-panel');
    await panel.getByRole('button', { name: 'Second − first', exact: true }).click();
    await expect(panel.getByTestId('dose-name')).toHaveText(`${REVERSED} minus Phantom plan dose`, { timeout: 60_000 });
    // The same analytic dose on two grids: the difference is 0 Gy to the stored precision.
    await expect(panel.getByTestId('dose-summary')).toContainText('Gy · 0.00 Gy to 0.00 Gy');
    await expect(panel.getByTestId('difference-not-available')).toBeVisible();
    for (const id of VIEWPORTS) {
      const view = page.locator(`[data-viewport-id="${id}"]`).locator('..');
      await expect(view.getByTestId('dose-layer')).toBeVisible();
      await expect(view.locator('[data-testid="isodose-line"]')).toHaveCount(0);
    }
    await expect(page.getByTestId('dose-legend')).toHaveCount(1);
    await expect(panel.getByTestId('dose-legend')).toContainText('Difference (second − first, Gy)');
    await expect(panel.getByTestId('dose-legend')).toContainText('No difference of 0.01 Gy or more');
  });

  test('@links:CRS-017 @testing:T2 the sum of two doses is reviewed like a dose: twice the dose, with its DVH and the double-counting warning', async ({ page }) => {
    await loadPhantom(page, 'uncompressed');
    for (const id of VIEWPORTS) await expectImage(page, id);
    await loadPhantomPlanDose(page);
    await useSecondDose(page, REVERSED);

    const panel = page.getByTestId('dose-panel');
    await panel.getByRole('button', { name: 'Sum', exact: true }).click();
    await expect(panel.getByTestId('dose-name')).toHaveText(`Sum of Phantom plan dose and ${REVERSED}`, { timeout: 60_000 });
    // Both doses name the phantom plan, so the sum counts it twice.
    await expect(panel.getByTestId('dose-double-count-warning')).toContainText('twice');
    await expect(panel.getByTestId('plan-none')).toContainText('no single plan');
    await expect(panel.getByTestId('dose-legend')).toContainText('Isodose (Gy)');
    // The 3 Gy sphere of each dose adds to 6 Gy.
    const evaluation = await openPlanStage(page);
    await expect(evaluation.locator('[data-structure="HOT"] [data-stat="Mean"]')).toHaveText('6.00', { timeout: 30_000 });
  });

  test('@links:CRS-017 @testing:T4 the DVHs and statistics of both doses are read together, each with its name', async ({ page }) => {
    await loadPhantom(page, 'uncompressed');
    for (const id of VIEWPORTS) await expectImage(page, id);
    await loadPhantomPlanDose(page);
    const evaluation = await openPlanStage(page);
    const row = (structure: string, dose: string) => evaluation.locator(`[data-testid="dvh-view-row"][data-structure="${structure}"][data-dose="${dose}"]`);
    const curve = (structure: string) => page.locator(`[data-testid="dvh-curve"][data-structure="${structure}"]`);

    // The same dose on another grid: both give 3 Gy to HOT, in two rows and two curves.
    await useSecondDose(page, REVERSED);
    for (const dose of ['First', 'Second']) await expect(row('HOT', dose).locator('[data-stat="Mean"]')).toHaveText('3.00', { timeout: 30_000 });
    await expect(curve('HOT')).toHaveCount(2);
    await expect(page.getByTestId('dvh-doses')).toContainText(`Second: ${REVERSED}`);

    // A dose of half the grid does not reach HOT: only its own row says so.
    await useSecondDose(page, 'Phantom plan dose (partial grid)');
    await expect(row('HOT', 'Second')).toContainText('Outside the dose', { timeout: 30_000 });
    await expect(row('HOT', 'First').locator('[data-stat="Mean"]')).toHaveText('3.00');
    await expect(row('MID', 'Second')).toContainText('% outside the dose', { timeout: 30_000 });
    await expect(row('MID', 'First')).not.toContainText('outside the dose');

    // The dose of one beam is not comparable with that of a plan.
    await useSecondDose(page, 'Phantom beam 1 dose');
    await expect(page.getByTestId('dvh-notes')).toContainText('Second dose not plotted: The doses cover different things');
    await expect(curve('HOT')).toHaveCount(1);
  });

  test('@links:CRS-017 @testing:T5 each clinical goal gives a verdict for both doses', async ({ page }) => {
    await seedPhantomProtocol(page);
    await loadPhantom(page, 'uncompressed');
    for (const id of VIEWPORTS) await expectImage(page, id);
    await loadPhantomPlanDose(page);
    await useSecondDose(page, REVERSED);
    const goals = (await openPlanStage(page)).getByTestId('clinical-goals');
    await goals.getByLabel('Protocol', { exact: true }).selectOption('Phantom check');
    await goals.getByRole('button', { name: 'Apply' }).click();
    const row = (structure: string, dose: string) => goals.locator(`[data-testid="goal-row"][data-structure="${structure}"][data-dose="${dose}"]`);
    for (const dose of ['First', 'Second']) {
      await expect(row('hot', dose)).toContainText('3.00 Gy', { timeout: 30_000 });
      await expect(row('hot', dose).getByTestId('goal-verdict')).toHaveText('Pass');
      await expect(row('MID', dose).getByTestId('goal-verdict')).toHaveText('Fail', { timeout: 30_000 });
    }

    // A dose of half the grid does not reach HOT: no verdict for it, and that of the first dose stays.
    await useSecondDose(page, 'Phantom plan dose (partial grid)');
    await expect(row('hot', 'Second')).toContainText('Not evaluated', { timeout: 30_000 });
    await expect(row('hot', 'First').getByTestId('goal-verdict')).toHaveText('Pass');
  });

  test('@links:CRS-017 @testing:T3 doses that cannot be combined are refused, and a dose that covers only part leaves structures marked incomplete', async ({ page }) => {
    await loadPhantom(page, 'uncompressed');
    for (const id of VIEWPORTS) await expectImage(page, id);
    await loadPhantomPlanDose(page);

    const panel = page.getByTestId('dose-panel');
    // A beam dose is not a whole-plan dose: it cannot be added to one, and the dose shown stays.
    await useSecondDose(page, 'Phantom beam 1 dose');
    await panel.getByRole('button', { name: 'Sum', exact: true }).click();
    await expect(panel.getByTestId('dose-combination-error')).toContainText('cover different things', { timeout: 60_000 });
    await expect(panel.getByTestId('dose-name')).toHaveText('Phantom plan dose');

    // A dose of half the grid: only the half both cover is combined.
    await useSecondDose(page, 'Phantom plan dose (partial grid)');
    await panel.getByRole('button', { name: 'Sum', exact: true }).click();
    await expect(panel.getByTestId('dose-name')).toHaveText('Sum of Phantom plan dose and Phantom plan dose (partial grid)', { timeout: 60_000 });
    // HOT lies beyond the half the second dose covers; MID straddles its edge.
    const evaluation = await openPlanStage(page);
    await expect(evaluation.locator('[data-testid="dvh-view-row"][data-structure="HOT"]')).toContainText('Outside the dose', { timeout: 30_000 });
    await expect(evaluation.locator('[data-testid="dvh-view-row"][data-structure="MID"]')).toContainText('% outside the dose', { timeout: 30_000 });
  });
});
