import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import type { StructureSet } from '@contourlab/shared-types';
import { ContourEngine } from '../../contouring/ContourEngine';
import { UndoRedoManager, installUndoHistoryReset } from '../../contouring/UndoRedoManager';
import { useStructureStore } from '../../store/structureStore';
import { useVolumeStore } from '../../store/volumeStore';
import { applyDraft } from '../draftFreshnessDecision';
import { replaceStructureSetsForSeries } from '../structurePersistence';
import { importRtstructDataset } from '../rtstructImport';

const SERIES_A = 'series-a';
const SERIES_B = 'series-b';

/** Structure sets as the repository gives them: always the same label and ROI number, only the contours differ. */
function importSet(seriesUID: string, x: number): StructureSet {
  return importRtstructDataset(
    {
      StructureSetLabel: 'RTSTRUCT',
      StructureSetROISequence: [{ ROINumber: 1, ROIName: 'PTV' }],
      ROIContourSequence: [
        {
          ReferencedROINumber: 1,
          ContourSequence: [0, 1].map((z) => ({ ContourData: [x, 0, z, x + 1, 0, z, x, 1, z] })),
        },
      ],
    },
    seriesUID
  );
}

const store = () => useStructureStore.getState();
const setOf = (seriesUID: string) => store().structureSets.find((set) => set.referencedSeriesUID === seriesUID)!;
const firstX = (seriesUID: string) => setOf(seriesUID).structures[0].contours.map((contour) => contour.points[0]);
const load = (set: StructureSet) =>
  store().replaceStructureSets(replaceStructureSetsForSeries(store().structureSets, [set], set.referencedSeriesUID));

function draw(seriesUID: string): boolean {
  const set = setOf(seriesUID);
  return ContourEngine.addContour(set.id, set.structures[0].id, {
    sopInstanceUID: 'sop-5',
    slicePosition: 5,
    points: new Float32Array([5, 5, 5, 6, 5, 5, 5, 6, 5]),
  });
}

let uninstall: () => void;

beforeEach(() => {
  UndoRedoManager.clear();
  useVolumeStore.setState({ activeSeriesUID: SERIES_A });
  useStructureStore.setState({
    structureSets: [],
    activeStructureSetId: null,
    activeStructureId: null,
    dirtySeriesUIDs: [],
    repositoryDirtySeriesUIDs: [],
    structureLoads: [],
  });
  uninstall = installUndoHistoryReset();
});

afterEach(() => {
  uninstall();
  useVolumeStore.setState({ activeSeriesUID: null });
});

describe('structure sets with the same label and ROI numbers', () => {
  it('@links:SRS-073 @testing:T5 adds a contour to the image set it is drawn on, not to another one loaded from the repository', () => {
    load(importSet(SERIES_A, 0));
    load(importSet(SERIES_B, 100));
    useVolumeStore.setState({ activeSeriesUID: SERIES_B });

    expect(draw(SERIES_B)).toBe(true);

    expect(firstX(SERIES_A)).toEqual([0, 0]);
    expect(firstX(SERIES_B)).toEqual([100, 100, 5]);
    expect(store().repositoryDirtySeriesUIDs).toEqual([SERIES_B]);
  });

  it('@links:SRS-073 @testing:T5 keeps drafts apart whose stored ids are the same', () => {
    for (const [seriesUID, x] of [[SERIES_A, 0], [SERIES_B, 100]] as const) {
      const set = { ...importSet(seriesUID, x), id: 'rtstruct-RTSTRUCT' };
      applyDraft(seriesUID, { version: 1, exportedAt: '2026-12-24T00:00:00.000Z', structureSets: [set], activeStructureSetId: set.id, activeStructureId: 'roi-1' });
      expect(store().activeStructureSetId).toBe(setOf(seriesUID).id);
      expect(store().activeStructureId).toBe('roi-1');
    }
    useVolumeStore.setState({ activeSeriesUID: SERIES_B });

    expect(draw(SERIES_B)).toBe(true);

    expect(firstX(SERIES_A)).toEqual([0, 0]);
    expect(firstX(SERIES_B)).toEqual([100, 100, 5]);
  });

  it.each([
    ['a replaced contour list', (set: StructureSet) => ContourEngine.replaceContours(set.id, 'roi-1', [set.structures[0].contours[0]])],
    ['a deleted contour', (set: StructureSet) => ContourEngine.deleteContourOnSlice(set.id, 'roi-1', (contour) => contour.slicePosition === 1, 1)],
  ])('@links:SRS-007 @testing:T11 does not undo %s on a version loaded after it', (_name, edit) => {
    load(importSet(SERIES_A, 0));
    expect(edit(setOf(SERIES_A))).toBe(true);
    expect(UndoRedoManager.canUndo()).toBe(true);

    load(importSet(SERIES_A, 100));

    expect(UndoRedoManager.canUndo()).toBe(false);
    expect(UndoRedoManager.undo()).toEqual({ applied: false });
    expect(firstX(SERIES_A)).toEqual([100, 100]);
  });

  it('@links:SRS-007 @testing:T11 keeps the history when a push is recorded and when another image set is loaded', () => {
    load(importSet(SERIES_A, 0));
    expect(draw(SERIES_A)).toBe(true);

    store().replaceStructureSets(store().structureSets.map((set) => ({ ...set, source: { type: 'rtstruct' as const, label: 'pushed' } })));
    load(importSet(SERIES_B, 100));
    load(importSet(SERIES_B, 200));

    expect(UndoRedoManager.undo()).toEqual({ applied: true });
    expect(firstX(SERIES_A)).toEqual([0, 0]);
  });
});
