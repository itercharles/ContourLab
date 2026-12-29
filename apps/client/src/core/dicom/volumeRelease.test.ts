import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useStructureStore } from '../store/structureStore';
import { useVolumeStore, type LoadedSeries } from '../store/volumeStore';
import { releaseOtherPatients } from './volumeRelease';

const cs = vi.hoisted(() => ({ volumes: new Map<string, { imageIds: string[] }>(), images: new Set<string>() }));
vi.mock('@cornerstonejs/core', () => ({
  cache: {
    getVolume: (id: string) => cs.volumes.get(id),
    removeVolumeLoadObject: (id: string) => cs.volumes.delete(id),
    getImageLoadObject: (id: string) => (cs.images.has(id) ? {} : undefined),
    removeImageLoadObject: (id: string) => {
      if (!cs.images.delete(id)) throw new Error('not in the cache');
    },
  },
}));

const series = (uid: string, patientId: string) =>
  ({ seriesUID: uid, cornerstoneVolumeId: `vol-${uid}`, volume: { pixelData: new Float32Array(8) }, patient: { id: patientId } }) as unknown as LoadedSeries;
const loaded = () => useVolumeStore.getState().loadedSeries.map(({ seriesUID }) => seriesUID);

beforeEach(() => {
  cs.volumes.clear();
  cs.images.clear();
  for (const uid of ['a1', 'a2', 'b1']) {
    cs.volumes.set(`vol-${uid}`, { imageIds: [`${uid}-1`, `${uid}-2`] });
    cs.images.add(`${uid}-1`).add(`${uid}-2`);
  }
  useStructureStore.setState({ repositoryDirtySeriesUIDs: [], dirtySeriesUIDs: [], structureLoads: [] });
  useVolumeStore.setState({ loadedSeries: [series('a1', 'A'), series('a2', 'A'), series('b1', 'B')], activeSeriesUID: 'b1' });
});

describe('releasing the images of other patients @links:SRS-073', () => {
  it('takes their image sets out of the workspace and all their images out of the cache @testing:T10', async () => {
    cs.images.delete('a1-2'); // Cornerstone may have dropped an image itself.
    const [first, , shown] = useVolumeStore.getState().loadedSeries;
    await releaseOtherPatients('b1');
    expect(loaded()).toEqual(['b1']);
    expect([...cs.volumes.keys()]).toEqual(['vol-b1']);
    expect([...cs.images]).toEqual(['b1-1', 'b1-2']);
    expect([first.volume.pixelData.length, shown.volume.pixelData.length]).toEqual([0, 8]);
    // The same object, so the views are not set up again.
    expect(useVolumeStore.getState().loadedSeries[0]).toBe(shown);
  });

  it('keeps the other image sets of the patient shown @testing:T10', async () => {
    useVolumeStore.setState({ activeSeriesUID: 'a1' });
    await releaseOtherPatients('a1');
    expect(loaded()).toEqual(['a1', 'a2']);
  });

  it('releases nothing when another image set was chosen meanwhile, because the views still show this one @testing:T10', async () => {
    useVolumeStore.setState({ activeSeriesUID: 'a1' });
    await releaseOtherPatients('b1');
    expect(loaded()).toEqual(['a1', 'a2', 'b1']);
    expect(cs.volumes.size).toBe(3);
  });

  it.each([
    ['not pushed', { repositoryDirtySeriesUIDs: ['a1'] }],
    ['not stored', { dirtySeriesUIDs: ['a1'] }],
    ['being loaded', { structureLoads: [{ token: 1, seriesUID: 'a1', kind: 'repository' as const }] }],
  ])('keeps an image set whose structures are %s @testing:T11', async (_, state) => {
    useStructureStore.setState(state);
    await releaseOtherPatients('b1');
    expect(loaded()).toEqual(['a1', 'b1']);
    expect(cs.images.has('a1-1')).toBe(true);
    expect(cs.images.has('a2-1')).toBe(false);
  });
});
