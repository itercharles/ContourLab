import { useStructureStore } from '../store/structureStore';
import { useVolumeStore } from '../store/volumeStore';

type Cache = typeof import('@cornerstonejs/core').cache;

/** Takes a volume and its images out of Cornerstone's cache; removing the volume alone leaves the images there. */
function removeFromCache(cache: Cache, volumeId: string): void {
  const imageIds = cache.getVolume(volumeId)?.imageIds;
  if (!imageIds) return;
  cache.removeVolumeLoadObject(volumeId);
  for (const imageId of imageIds) {
    if (cache.getImageLoadObject(imageId)) cache.removeImageLoadObject(imageId, { force: true });
  }
}

/**
 * Releases the images of every patient but the one shown (SWDD-002). Call it once the views show
 * `shownSeriesUID`: a volume must not be removed while it is on a view. Image sets with changes that
 * are not pushed or not stored, or with a structure set being loaded, stay.
 */
export async function releaseOtherPatients(shownSeriesUID: string): Promise<void> {
  // Before the check: from there on nothing may come in between, such as the patient being opened again.
  const { cache } = await import('@cornerstonejs/core');
  const { loadedSeries, activeSeriesUID, removeSeries } = useVolumeStore.getState();
  const shown = loadedSeries.find((series) => series.seriesUID === shownSeriesUID);
  if (!shown || activeSeriesUID !== shownSeriesUID) return;

  const { repositoryDirtySeriesUIDs, dirtySeriesUIDs, structureLoads } = useStructureStore.getState();
  const inUse = new Set([...repositoryDirtySeriesUIDs, ...dirtySeriesUIDs, ...structureLoads.map((load) => load.seriesUID)]);
  const released = loadedSeries.filter((series) => series.patient.id !== shown.patient.id && !inUse.has(series.seriesUID));
  if (released.length === 0) return;

  removeSeries(released.map((series) => series.seriesUID));
  for (const { volume, cornerstoneVolumeId } of released) {
    removeFromCache(cache, cornerstoneVolumeId);
    // The voxels are a second copy, and callbacks of an earlier render can still hold the volume.
    volume.pixelData = new Float32Array(0);
  }
}
