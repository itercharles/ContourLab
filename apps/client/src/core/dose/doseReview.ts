import type { DoseGrid, Structure } from '@contourlab/shared-types';
import { DicomMetadataStore } from '../dicom/DicomMetadataStore';
import { findRtplanMetadata, retrieveDicomWebInstance, type DicomWebInstanceRef } from '../dicom/dicomWebClient';
import { slicePositionZ } from '../dicom/slicePosition';
import { useDoseStore, type PlanState } from '../store/doseStore';
import { useStructureStore } from '../store/structureStore';
import { useVolumeStore } from '../store/volumeStore';
import { matchStructure } from './clinicalGoals';
import { createDvhWorker, DvhClient, type WorkerLike } from './dvhClient';
import { importRtdoseArrayBuffer } from './rtdoseImport';
import { parseRtplanMetadata } from './rtplanSummary';

const RECOMPUTE_DEBOUNCE_MS = 300;

/** Retrieves an RT Dose and loads it, or records why it was refused (SRS-059). */
export async function loadRtdose(instance: DicomWebInstanceRef): Promise<void> {
  const store = useDoseStore.getState();
  const activeSeriesUID = useVolumeStore.getState().activeSeriesUID;
  if (!activeSeriesUID) {
    store.setLoadError('Open an image set before loading a dose.');
    return;
  }
  const frameOfReferenceUID = DicomMetadataStore.getFirstImageMetadataForSeries(activeSeriesUID)?.frameOfReferenceUID ?? '';
  store.setLoading(true);
  try {
    const buffer = await retrieveDicomWebInstance(instance);
    // The image set may have changed while the dose was being retrieved.
    if (useVolumeStore.getState().activeSeriesUID !== activeSeriesUID) return;
    const result = await importRtdoseArrayBuffer(buffer, frameOfReferenceUID);
    if (result.ok) {
      useDoseStore.getState().setGrid(result.grid);
      void loadPlanForDose(result.grid, instance.studyInstanceUID);
    } else {
      useDoseStore.getState().setLoadError(result.reason);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    useDoseStore.getState().setLoadError(`The RT Dose could not be retrieved: ${message}`);
  }
}

/**
 * Finds and summarises the RT Plan the loaded dose names, in the dose's study, or records why there is
 * none (SYS-027). A result is applied only while this grid is still the loaded dose, so a slow read
 * never lands on a later dose (SRS-065 T1).
 */
export async function loadPlanForDose(grid: DoseGrid, studyInstanceUID: string): Promise<void> {
  const apply = (state: PlanState) => {
    if (useDoseStore.getState().grid === grid) useDoseStore.getState().setPlan(state);
  };
  if (!grid.referencedPlanSopInstanceUID) {
    apply({ status: 'none', reason: 'The dose names no RT Plan.' });
    return;
  }
  apply({ status: 'loading' });
  try {
    const dataset = await findRtplanMetadata(studyInstanceUID, grid.referencedPlanSopInstanceUID);
    if (!dataset) {
      apply({ status: 'none', reason: 'The RT Plan this dose was calculated for is not in this study in the repository.' });
      return;
    }
    const result = parseRtplanMetadata(dataset, grid.frameOfReferenceUID);
    apply(result.ok ? { status: 'loaded', plan: result.plan } : { status: 'none', reason: result.reason });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    apply({ status: 'none', reason: `The RT Plan could not be read: ${message}` });
  }
}

export function unloadDose(): void {
  useDoseStore.getState().clear();
}

/** Structures of the active image set's active structure set: the ones a DVH can be computed for. */
export function activeStructures(): Structure[] {
  const { activeSeriesUID } = useVolumeStore.getState();
  const { structureSets, activeStructureSetId } = useStructureStore.getState();
  const set = structureSets.find((candidate) => candidate.id === activeStructureSetId && candidate.referencedSeriesUID === activeSeriesUID);
  return set?.structures ?? [];
}

/**
 * The structures whose DVH is needed: those selected for the plot and those a clinical goal
 * matches by name (SWDD-024), so a goal is evaluated whether or not its structure is selected.
 */
export function dvhTargetIds(): string[] {
  const { selectedStructureIds, goals } = useDoseStore.getState();
  const structures = activeStructures();
  const ids = new Set(selectedStructureIds);
  for (const goal of goals) {
    const match = matchStructure(goal.structureName, structures);
    if ('structure' in match) ids.add(match.structure.id);
  }
  return [...ids];
}

/**
 * Keeps the dose and its DVHs in step with the workspace: clears the dose when the image set
 * changes, posts the grid to the worker, and recomputes a target structure's DVH when its
 * contours change (SWDD-023, SWDD-024). Call once at startup; returns the uninstaller.
 */
export function installDoseReview(workerFactory: () => WorkerLike = createDvhWorker): () => void {
  let client: DvhClient | null = null;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const ensureClient = () => {
    if (!client) {
      client = new DvhClient(workerFactory(), {
        onResult: (result) => useDoseStore.getState().setDvhEntry(result.structureId, result),
        onError: (structureId, _revision, message) => useDoseStore.getState().setDvhEntry(structureId, { status: 'error', message }),
      });
    }
    return client;
  };

  const schedule = (structureId: string, delay: number) => {
    const dose = useDoseStore.getState();
    if (!dose.grid) return;
    const revision = dose.bumpRevision(structureId);
    dose.setDvhEntry(structureId, { status: 'recomputing' });
    const pending = timers.get(structureId);
    if (pending) clearTimeout(pending);
    timers.set(structureId, setTimeout(() => {
      timers.delete(structureId);
      const structure = activeStructures().find((candidate) => candidate.id === structureId);
      const series = useVolumeStore.getState().loadedSeries.find((s) => s.seriesUID === useVolumeStore.getState().activeSeriesUID);
      if (!structure || !series || !useDoseStore.getState().grid) return;
      const { dimensions, spacing, origin, directionCosines } = series.volume;
      ensureClient().compute({
        structureId,
        revision,
        contours: structure.contours,
        volume: { dimensions, spacing, origin, directionCosines },
        slicePositions: series.series.instances.flatMap((instance) => {
          const z = slicePositionZ(instance);
          return z === undefined ? [] : [z];
        }),
      });
    }, delay));
  };

  const unsubscribeVolume = useVolumeStore.subscribe((state, previous) => {
    if (state.activeSeriesUID !== previous.activeSeriesUID && useDoseStore.getState().grid) unloadDose();
  });

  // A target with no DVH entry yet (newly selected, newly matched by a goal after a rename, an added
  // structure, another RTSTRUCT or structure set) is computed now, so no goal is left evaluating.
  const scheduleMissing = () => {
    const { grid, dvh } = useDoseStore.getState();
    if (!grid) return;
    dvhTargetIds().filter((id) => !dvh[id]).forEach((id) => schedule(id, 0));
  };

  const unsubscribeDose = useDoseStore.subscribe((state, previous) => {
    if (state.grid !== previous.grid) {
      ensureClient().setGrid(state.grid);
      if (state.grid) dvhTargetIds().forEach((id) => schedule(id, 0));
    } else if (state.selectedStructureIds !== previous.selectedStructureIds || state.goals !== previous.goals) {
      scheduleMissing();
    }
  });

  const unsubscribeStructures = useStructureStore.subscribe((state, previous) => {
    if (state.structureSets === previous.structureSets && state.activeStructureSetId === previous.activeStructureSetId) return;
    if (!useDoseStore.getState().grid) return;
    const targets = new Set(dvhTargetIds());
    const before = new Map<string, Structure>();
    previous.structureSets.forEach((set) => set.structures.forEach((s) => before.set(s.id, s)));
    for (const set of state.structureSets) {
      for (const structure of set.structures) {
        if (!targets.has(structure.id)) continue;
        const prior = before.get(structure.id);
        if (!prior || prior.contours === structure.contours) continue;
        schedule(structure.id, RECOMPUTE_DEBOUNCE_MS);
      }
    }
    scheduleMissing();
  });

  return () => {
    unsubscribeVolume();
    unsubscribeDose();
    unsubscribeStructures();
    timers.forEach((timer) => clearTimeout(timer));
    client?.dispose();
    client = null;
  };
}
