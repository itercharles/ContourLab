import type { StructureType } from '@contourlab/shared-types';
import { structureLoadBlock } from '../contouring/structureGuard';
import { useStructureStore } from '../store/structureStore';
import { StructureSetManager } from './StructureSetManager';

export type CreateStructureResult =
  | { ok: true; structureSetId: string; structureId: string }
  | { ok: false; reason: string };

/**
 * Create a structure for the image set shown, making it the active structure.
 * Used by the structure panel and by the card that opens when a drawing tool is chosen with nothing to draw on.
 */
export function createStructureForSeries(
  seriesUID: string | null,
  name: string,
  type: StructureType
): CreateStructureResult {
  if (!seriesUID) return { ok: false, reason: 'Load an image set first.' };
  const loading = structureLoadBlock(seriesUID);
  if (loading) return { ok: false, reason: loading };
  const trimmed = name.trim();
  if (!trimmed) return { ok: false, reason: 'Enter a name for the structure.' };

  const store = useStructureStore.getState();
  const setsOfSeries = store.structureSets.filter((set) => set.referencedSeriesUID === seriesUID);
  const set =
    setsOfSeries.find((candidate) => candidate.id === store.activeStructureSetId) ??
    setsOfSeries[0] ??
    StructureSetManager.createStructureSet(seriesUID);

  try {
    const structure = StructureSetManager.createStructure(set.id, trimmed, type);
    store.setActiveStructureSet(set.id);
    store.setActiveStructure(structure.id);
    return { ok: true, structureSetId: set.id, structureId: structure.id };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : 'Failed to add structure.' };
  }
}
