import { beforeEach, describe, expect, it } from 'vitest';
import { useStructureStore } from './structureStore';
import type { StructureSet } from '@contourlab/shared-types';

function makeStructureSet(seriesUID = 'series-1'): StructureSet {
  return {
    id: `ss-${seriesUID}`,
    label: seriesUID,
    referencedSeriesUID: seriesUID,
    version: 1,
    structures: [],
  };
}

beforeEach(() => {
  useStructureStore.setState({
    structureSets: [],
    activeStructureSetId: null,
    activeStructureId: null,
    dirtySeriesUIDs: [],
    repositoryDirtySeriesUIDs: [],
  });
});

describe('structureStore dirty tracking @links:SRS-010', () => {
  it('marks a series dirty when a structure set is added @testing:T5 @testing:T8', () => {
    useStructureStore.getState().addStructureSet(makeStructureSet());

    expect(useStructureStore.getState().dirtySeriesUIDs).toEqual(['series-1']);
    expect(useStructureStore.getState().repositoryDirtySeriesUIDs).toEqual(['series-1']);
  });

  it('clears draft dirty state for a specific series without clearing repository dirty state @testing:T6', () => {
    const store = useStructureStore.getState();
    store.addStructureSet(makeStructureSet('series-1'));
    store.addStructureSet(makeStructureSet('series-2'));

    store.markSeriesClean('series-1');

    expect(useStructureStore.getState().dirtySeriesUIDs).toEqual(['series-2']);
    expect(useStructureStore.getState().repositoryDirtySeriesUIDs).toEqual([
      'series-1',
      'series-2',
    ]);
  });

  it('clears repository dirty state for a specific series @testing:T7', () => {
    const store = useStructureStore.getState();
    store.addStructureSet(makeStructureSet('series-1'));
    store.addStructureSet(makeStructureSet('series-2'));

    store.markSeriesRepositoryClean('series-1');

    expect(useStructureStore.getState().repositoryDirtySeriesUIDs).toEqual(['series-2']);
  });

  it('ends only the load whose token is given, also when two loads overlap @links:SRS-073 @testing:T1', () => {
    const store = useStructureStore.getState();
    const first = store.beginStructureLoad('series-1', 'repository');
    const second = store.beginStructureLoad('series-2', 'repository');
    const nested = store.beginStructureLoad('series-1', 'repository');

    store.endStructureLoad(first);
    expect(useStructureStore.getState().structureLoads.map((load) => load.seriesUID)).toEqual(['series-2', 'series-1']);
    store.endStructureLoad(nested);
    store.endStructureLoad(second);
    expect(useStructureStore.getState().structureLoads).toEqual([]);
  });

  it('counts edits per series, and does not count a volume refresh or showing and hiding @links:SRS-073 @testing:T2', () => {
    const revision = () => useStructureStore.getState().editRevisions['series-revision'] ?? 0;
    const store = useStructureStore.getState();
    store.addStructureSet({ ...makeStructureSet('series-revision'), id: 'ss-revision' });
    expect(revision()).toBe(1);

    store.addStructure('ss-revision', {
      id: 's', name: 'Cord', type: 'OAR', color: [0, 255, 0], contours: [], isVisible: true, isLocked: false, volume_cc: 0,
    });
    expect(revision()).toBe(2);
    store.setStructureVolume('ss-revision', 's', 3);
    store.setStructureVisible('ss-revision', 's', false);
    expect(useStructureStore.getState().structureSets.find((set) => set.id === 'ss-revision')?.structures[0].isVisible).toBe(false);
    expect(revision()).toBe(2);
  });
});

describe('structureStore locked structures @links:SYS-003', () => {
  function setWithStructure(isLocked: boolean): StructureSet {
    return {
      ...makeStructureSet(),
      structures: [
        {
          id: 'structure-1',
          name: 'PTV',
          type: 'PTV',
          color: [0, 0, 255],
          contours: [],
          isVisible: true,
          isLocked,
          volume_cc: 0,
        },
      ],
    };
  }
  const structureOf = () => useStructureStore.getState().structureSets[0].structures[0];

  it('does not delete a locked structure @testing:T4', () => {
    useStructureStore.getState().addStructureSet(setWithStructure(true));
    useStructureStore.getState().deleteStructure('ss-series-1', 'structure-1');
    expect(useStructureStore.getState().structureSets[0].structures).toHaveLength(1);
  });

  it('does not change the type or contours of a locked structure, but still changes colour and name @testing:T4', () => {
    useStructureStore.getState().addStructureSet(setWithStructure(true));
    const slice = { referencedSOPInstanceUID: 'sop', slicePosition: 1, points: new Float32Array(9), isClosed: true };
    useStructureStore.getState().updateStructure('ss-series-1', 'structure-1', {
      type: 'OAR',
      contours: [slice],
      color: [1, 2, 3],
      name: 'Renamed',
    });

    expect(structureOf().type).toBe('PTV');
    expect(structureOf().contours).toHaveLength(0);
    expect(structureOf().color).toEqual([1, 2, 3]);
    expect(structureOf().name).toBe('Renamed');
  });

  it('allows the lock to be released, after which the structure can be edited and deleted @testing:T4', () => {
    useStructureStore.getState().addStructureSet(setWithStructure(true));
    useStructureStore.getState().updateStructure('ss-series-1', 'structure-1', { isLocked: false });
    useStructureStore.getState().updateStructure('ss-series-1', 'structure-1', { type: 'OAR' });
    expect(structureOf().type).toBe('OAR');

    useStructureStore.getState().deleteStructure('ss-series-1', 'structure-1');
    expect(useStructureStore.getState().structureSets[0].structures).toHaveLength(0);
  });
});
