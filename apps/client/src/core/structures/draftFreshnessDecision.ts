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
  store.replaceStructureSets(replaceStructureSetsForSeries(store.structureSets, draft.structureSets, seriesUID));
  store.setActiveStructureSet(draft.activeStructureSetId);
  store.setActiveStructure(draft.activeStructureId);
  store.markSeriesDirty(seriesUID);
  // It came from the draft storage, so it does not have to be stored again.
  store.markSeriesClean(seriesUID);
}
