import { v4 as uuidv4 } from 'uuid';
import { useStructureStore } from '../store/structureStore';
import { checkDraftAgainstRepository } from './draftFreshness';
import { loadStructureDraftForSeries } from './structureDraftStore';
import { replaceStructureSetsForSeries, type ImportedStructurePayload } from './structurePersistence';

export type DraftDecision =
  | { status: 'none' }
  | { status: 'restore'; draft: ImportedStructurePayload }
  | { status: 'declined' };

/**
 * What to do with the local draft of an image series. Only edited structure sets are stored as drafts, so a
 * draft stands for work that is not in the repository: it is restored, unless the repository holds something
 * newer and the user prefers that.
 */
export async function resolveDraft(
  seriesUID: string,
  studyInstanceUID: string | undefined,
  isCancelled: () => boolean = () => false
): Promise<DraftDecision> {
  const draft = await loadStructureDraftForSeries(seriesUID);
  if (!draft || draft.structureSets.length === 0 || isCancelled()) return { status: 'none' };

  const freshness = await checkDraftAgainstRepository(studyInstanceUID, seriesUID, draft.exportedAt);
  if (isCancelled()) return { status: 'none' };
  if (freshness.status !== 'repository-newer') return { status: 'restore', draft };

  const keepDraft = window.confirm(
    `The repository has the structure set "${freshness.label}" saved ${freshness.repositorySavedAt.toLocaleString()}, ` +
      `newer than your local draft from ${new Date(draft.exportedAt).toLocaleString()}.\n\n` +
      'Restoring the older draft and pushing it would replace the newer work. Restore the draft anyway?'
  );
  return keepDraft ? { status: 'restore', draft } : { status: 'declined' };
}

/** Put a draft in the workspace. Its changes are not in the repository, so the series can be pushed at once. */
export function applyDraft(seriesUID: string, draft: ImportedStructurePayload): void {
  const store = useStructureStore.getState();
  // Drafts written before CR-109 hold ids made from the label, which another image set can have too.
  const restored = draft.structureSets.map((set) => ({ ...set, id: uuidv4() }));
  const activeIndex = draft.structureSets.findIndex((set) => set.id === draft.activeStructureSetId);
  store.replaceStructureSets(replaceStructureSetsForSeries(store.structureSets, restored, seriesUID));
  // A draft stored after the user had left the image set names no active set; its first one is shown.
  const active = restored[activeIndex] ?? restored[0];
  store.setActiveStructureSet(active?.id ?? null);
  store.setActiveStructure(activeIndex === -1 ? active?.structures[0]?.id ?? null : draft.activeStructureId);
  store.markSeriesDirty(seriesUID);
  // It came from the draft storage, so it does not have to be stored again.
  store.markSeriesClean(seriesUID);
}
