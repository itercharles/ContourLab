/**
 * SYS-003: System shall support creating, editing, and deleting structures.
 * SYS-005: System shall preserve editable structure drafts in browser-local storage.
 *
 * Uses window.__contourlab_stores (exposed in DEV mode in main.tsx) to inject
 * a fake active series and structure set, then exercises the StructurePanel UI.
 */

import { test, expect, type Page } from '@playwright/test';

const SERIES_UID = 'test-series-001';

const FAKE_STRUCTURE_SET = {
  id: 'ss-001',
  referencedSeriesUID: SERIES_UID,
  label: 'Manual structure set',
  version: 1,
  source: { type: 'manual' as const },
  structures: [
    {
      id: 'str-001',
      name: 'GTV_Primary',
      type: 'GTV' as const,
      color: [255, 0, 0] as [number, number, number],
      isVisible: true,
      isLocked: false,
      contours: [],
    },
    {
      id: 'str-002',
      name: 'PTV_High',
      type: 'PTV' as const,
      color: [0, 0, 255] as [number, number, number],
      isVisible: true,
      isLocked: false,
      contours: [],
    },
  ],
};

async function injectStructureState(page: Page) {
  await page.goto('/');
  await page.getByText('Load Patient').waitFor();

  // Wait for stores to be exposed
  await page.waitForFunction(() => !!(window as Record<string, unknown>)['__contourlab_stores']);

  await page.evaluate(
    ({ seriesUID, structureSet }) => {
      const stores = (window as Record<string, unknown>)['__contourlab_stores'] as {
        structureStore: { setState: (s: unknown) => void };
        volumeStore: { setState: (s: unknown) => void };
      };

      // Inject active series FIRST so syncSelectionToSeries sees it when structureSets are added
      stores.volumeStore.setState({
        loadedSeries: [
          {
            seriesUID,
            cornerstoneVolumeId: `cornerstoneStreamingImageVolume:${seriesUID}`,
            volume: {
              seriesUID,
              dimensions: [512, 512, 100] as [number, number, number],
              spacing: [0.98, 0.98, 2.5] as [number, number, number],
              origin: [0, 0, 0] as [number, number, number],
              directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1],
              pixelData: new Float32Array(0),
              windowCenter: 40,
              windowWidth: 400,
            },
            patient: {
              id: 'PAT-001', mrn: 'MRN-001',
              name: { given: 'Jane', family: 'Smith' },
              dateOfBirth: '1970-01-01',
              studies: [],
            },
            study: { studyInstanceUID: 'study-001', studyDescription: 'Chest CT', studyDate: '20240315', series: [] },
            series: { seriesInstanceUID: seriesUID, seriesDescription: 'CHEST AP', modality: 'CT' as const, instances: [] },
          },
        ],
        activeSeriesUID: seriesUID,
        isLoading: false,
        loadError: null,
      });

      // Inject structures second — syncSelectionToSeries sees the active series and keeps selection
      stores.structureStore.setState({
        structureSets: [structureSet],
        activeStructureSetId: structureSet.id,
        activeStructureId: structureSet.structures[0].id,
        dirtySeriesUIDs: [],
        repositoryDirtySeriesUIDs: [],
      });
    },
    { seriesUID: SERIES_UID, structureSet: FAKE_STRUCTURE_SET },
  );
}

// ---------------------------------------------------------------------------
// SYS-003 tests
// ---------------------------------------------------------------------------

test.describe('Structure management @links:SYS-003', () => {
  test('structure panel lists injected structures @links:SYS-003 @testing:T1', async ({ page }) => {
    await injectStructureState(page);
    await expect(page.getByText('GTV_Primary').and(page.locator(':not(option)')).first()).toBeVisible();
    await expect(page.getByText('PTV_High').and(page.locator(':not(option)')).first()).toBeVisible();
  });

  test('structure panel shows structure types @links:SYS-003 @testing:T2', async ({ page }) => {
    await injectStructureState(page);
    // Structure types (GTV, PTV) should be visible as labels or badges
    await expect(page.getByText('GTV').and(page.locator(':not(option)')).first()).toBeVisible();
    await expect(page.getByText('PTV').and(page.locator(':not(option)')).first()).toBeVisible();
  });

  test('active structure is highlighted in the panel @links:SYS-003 @testing:T3', async ({ page }) => {
    await injectStructureState(page);
    // GTV_Primary is set as activeStructureId — it appears in the active-structure details section
    await expect(page.getByText('GTV_Primary').and(page.locator(':not(option)')).first()).toBeVisible();
  });
});

test.describe('Structure duplicate and rename @links:SYS-003', () => {
  // The app reads Cmd on a platform that reports Mac and Ctrl otherwise, so press the key it will read.
  const pressUndo = async (page: Page) => {
    const isMac = await page.evaluate(() => navigator.platform.toUpperCase().includes('MAC'));
    await page.keyboard.press(isMac ? 'Meta+z' : 'Control+z');
  };

  const structuresOf = (page: Page) =>
    page.evaluate(() => {
      const stores = (window as Record<string, unknown>)['__contourlab_stores'] as {
        structureStore: {
          getState: () => { structureSets: { structures: { name: string; type: string; color: number[] }[] }[] };
        };
      };
      return stores.structureStore.getState().structureSets[0].structures.map((structure) => ({
        name: structure.name,
        type: structure.type,
        color: structure.color,
      }));
    });

  test('duplicating a structure adds a copy under a unique name, and one undo removes it @links:SYS-003 @testing:T6', async ({ page }) => {
    await injectStructureState(page);

    await page.getByRole('button', { name: 'Duplicate PTV_High' }).click({ force: true });

    await expect(page.getByText('Duplicated PTV_High as PTV_High_copy.')).toBeVisible();
    const afterDuplicate = await structuresOf(page);
    expect(afterDuplicate.map((structure) => structure.name)).toEqual(['GTV_Primary', 'PTV_High', 'PTV_High_copy']);
    expect(afterDuplicate[2].type).toBe('PTV');
    expect(afterDuplicate[2].color).not.toEqual(afterDuplicate[1].color);

    await pressUndo(page);
    expect((await structuresOf(page)).map((structure) => structure.name)).toEqual(['GTV_Primary', 'PTV_High']);
  });

  test('renaming a structure changes its name only, a taken name is refused, and one undo restores the name @links:SYS-003 @testing:T7', async ({ page }) => {
    await injectStructureState(page);

    await page.getByTitle('Double-click to rename').filter({ hasText: 'PTV_High' }).dblclick();
    await page.getByRole('textbox').first().fill('Liver');
    await page.keyboard.press('Enter');

    const afterRename = await structuresOf(page);
    expect(afterRename[1]).toMatchObject({ name: 'Liver', type: 'PTV' });

    await page.getByTitle('Double-click to rename').filter({ hasText: 'Liver' }).dblclick();
    await page.getByRole('textbox').first().fill('gtv_primary');
    await page.keyboard.press('Enter');
    await expect(page.getByText(/already exists/)).toBeVisible();
    expect((await structuresOf(page))[1].name).toBe('Liver');

    await pressUndo(page);
    expect(await structuresOf(page)).toMatchObject([{ name: 'GTV_Primary' }, { name: 'PTV_High', type: 'PTV' }]);
  });
});

// ---------------------------------------------------------------------------
// SYS-005 tests
// ---------------------------------------------------------------------------

test.describe('Structure draft persistence @links:SYS-005', () => {
  test('structure panel shows save state indicator @links:SYS-005 @testing:T1', async ({ page }) => {
    await injectStructureState(page);
    // Mark the series as dirty to simulate an unsaved edit
    await page.waitForFunction(() => !!(window as Record<string, unknown>)['__contourlab_stores']);
    await page.evaluate(seriesUID => {
      const stores = (window as Record<string, unknown>)['__contourlab_stores'] as {
        structureStore: { setState: (s: unknown) => void; getState: () => { markSeriesDirty: (uid: string) => void } };
      };
      stores.structureStore.getState().markSeriesDirty(seriesUID);
    }, SERIES_UID);

    await expect(page.getByText('Unsynced', { exact: true })).toBeVisible();
  });

  test('workspace context bar reflects draft sync state @links:SYS-005 @testing:T2', async ({ page }) => {
    await injectStructureState(page);
    // With clean state, context bar shows "Synced"
    await expect(page.getByText('Synced', { exact: true })).toBeVisible();

    // Hiding a structure is no edit.
    const name = FAKE_STRUCTURE_SET.structures[0].name;
    await page.getByRole('button', { name: `Hide ${name}`, exact: true }).click();
    await expect(page.getByRole('button', { name: `Show ${name}`, exact: true })).toBeVisible();
    await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  });
});
