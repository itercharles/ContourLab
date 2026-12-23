import { useStructureStore } from '../store/structureStore';
import { useVolumeStore } from '../store/volumeStore';

export const STRUCTURE_LOADING_REASON = 'Wait until the structure set has loaded.';

/** Why the structures of an image series cannot be edited while they are being loaded, or null. */
export function structureLoadBlock(seriesUID: string | null = useVolumeStore.getState().activeSeriesUID): string | null {
  const loading = useStructureStore.getState().structureLoads.some((load) => load.seriesUID === seriesUID);
  return loading ? STRUCTURE_LOADING_REASON : null;
}

/** Whether the structures of the image set shown are being loaded (they are replaced when that ends). */
export function useStructuresLoading(): boolean {
  const activeSeriesUID = useVolumeStore((s) => s.activeSeriesUID);
  return useStructureStore((s) => s.structureLoads.some((load) => load.seriesUID === activeSeriesUID));
}

// Why a structure cannot be edited right now, or null when it can. Used by undo and redo, which run
// long after the edit was first allowed: the structure may have been locked or deleted since.
export function structureEditBlock(structureSetId: string, structureId: string): string | null {
  const structureSet = useStructureStore.getState().structureSets.find((set) => set.id === structureSetId);
  const structure = structureSet?.structures.find((candidate) => candidate.id === structureId);
  if (!structureSet || !structure) return 'The structure no longer exists.';
  const loading = structureLoadBlock(structureSet.referencedSeriesUID);
  if (loading) return loading;
  if (structure.isLocked ?? false) return `${structure.name} is locked.`;
  return null;
}

export function structureExists(structureSetId: string, structureId: string): boolean {
  return useStructureStore
    .getState()
    .structureSets.find((set) => set.id === structureSetId)
    ?.structures.some((structure) => structure.id === structureId) ?? false;
}
