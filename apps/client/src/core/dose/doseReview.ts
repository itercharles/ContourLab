import type { DoseGrid, Structure, StructureSet } from '@contourlab/shared-types';
import { DicomMetadataStore } from '../dicom/DicomMetadataStore';
import { findRtplanMetadata, retrieveDicomWebInstance, type DicomWebInstanceRef } from '../dicom/dicomWebClient';
import { slicePositionZ } from '../dicom/slicePosition';
import { useDoseStore, type DoseView, type PlanState } from '../store/doseStore';
import { useStructureStore } from '../store/structureStore';
import { useVolumeStore } from '../store/volumeStore';
import { matchStructure } from './clinicalGoals';
import { createDoseCombineWorker, DoseCombineClient, type CombineWorkerLike } from './doseCombineClient';
import { isPlotted } from './dvh';
import { createDvhWorker, DvhClient, type WorkerLike } from './dvhClient';
import { comparedGrid } from './dvhComparison';
import { importRtdoseArrayBuffer } from './rtdoseImport';
import { parseRtplanMetadata } from './rtplanSummary';

const RECOMPUTE_DEBOUNCE_MS = 300;

// The dose last asked for; a retrieval answers only while it is still this one (SRS-059 T8).
let doseRequest = 0;

/** Retrieves an RT Dose and loads it, or records why it was refused (SRS-059). */
export async function loadRtdose(instance: DicomWebInstanceRef): Promise<void> {
  const store = useDoseStore.getState();
  const activeSeriesUID = useVolumeStore.getState().activeSeriesUID;
  if (!activeSeriesUID) {
    store.setLoadError('Open an image set before loading a dose.');
    return;
  }
  const frameOfReferenceUID = DicomMetadataStore.getFirstImageMetadataForSeries(activeSeriesUID)?.frameOfReferenceUID ?? '';
  doseRequest += 1;
  const request = doseRequest;
  store.setLoading(true);
  // The image set may change, or another dose be asked for, while this one is retrieved and read.
  const current = () => request === doseRequest && useVolumeStore.getState().activeSeriesUID === activeSeriesUID;
  try {
    const buffer = await retrieveDicomWebInstance(instance);
    if (!current()) return;
    const result = await importRtdoseArrayBuffer(buffer, frameOfReferenceUID);
    if (!current()) return;
    if (result.ok) {
      cancelCombination();
      useDoseStore.getState().setGrid(result.grid, instance.studyInstanceUID);
      void loadPlanForDose(result.grid, instance.studyInstanceUID);
    } else {
      useDoseStore.getState().setLoadError(result.reason);
    }
  } catch (error) {
    if (!current()) return;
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
  // A plan loaded on its own that this dose names is kept as it is (SRS-071 T3).
  const held = useDoseStore.getState();
  if (held.planAlone && held.plan?.status === 'loaded' && held.plan.plan.sopInstanceUID === grid.referencedPlanSopInstanceUID) return;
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

// The plan last asked for; a read answers only while it is still this one (SRS-071 T2).
let planRequest = 0;

/**
 * Loads an RT Plan of the repository on its own, without a dose (SRS-071): it is shown in the dose
 * panel and its beams on the views. A plan that cannot be read, or whose frame of reference differs
 * from the active image set's, is refused with the reason.
 */
export async function loadPlan(ref: { studyInstanceUID: string; sopInstanceUID: string }): Promise<void> {
  const activeSeriesUID = useVolumeStore.getState().activeSeriesUID;
  const store = useDoseStore.getState();
  if (!activeSeriesUID) {
    store.setPlanAlone({ status: 'none', reason: 'Open an image set before loading a plan.' });
    return;
  }
  const frameOfReferenceUID = DicomMetadataStore.getFirstImageMetadataForSeries(activeSeriesUID)?.frameOfReferenceUID ?? '';
  planRequest += 1;
  const request = planRequest;
  store.setPlanAlone({ status: 'loading' });
  const current = () => request === planRequest && useVolumeStore.getState().activeSeriesUID === activeSeriesUID;
  try {
    const dataset = await findRtplanMetadata(ref.studyInstanceUID, ref.sopInstanceUID);
    if (!current()) return;
    if (!dataset) {
      useDoseStore.getState().setPlanAlone({ status: 'none', reason: 'The RT Plan is not in this study in the repository.' });
      return;
    }
    const result = parseRtplanMetadata(dataset, frameOfReferenceUID);
    useDoseStore.getState().setPlanAlone(
      result.ok
        ? { status: 'loaded', plan: result.plan }
        : { status: 'none', reason: result.reason.replace('from the dose, so it is not the plan of this dose', 'from the image set') },
    );
  } catch (error) {
    if (!current()) return;
    const message = error instanceof Error ? error.message : String(error);
    useDoseStore.getState().setPlanAlone({ status: 'none', reason: `The RT Plan could not be read: ${message}` });
  }
}

/** Removes a plan loaded on its own, and cancels a read that is still running. */
export function unloadPlan(): void {
  planRequest += 1;
  useDoseStore.getState().unloadPlan();
}

export function unloadDose(): void {
  doseRequest += 1;
  cancelCombination();
  useDoseStore.getState().clear();
}

let combiner: DoseCombineClient | null = null;
let combineWorkerFactory: (() => CombineWorkerLike) | null = null;
// The second dose last asked for; a retrieval answers only while it is still this one (SRS-067 T4).
let secondRequest = 0;

function cancelCombination(): void {
  secondRequest += 1;
  combiner?.cancel();
}

/**
 * Retrieves a second RT Dose of the active image set and holds it beside the first (SRS-067). It
 * passes the same checks as a first dose; a refusal is shown beside the list and the first dose and
 * what is drawn stay as they are.
 */
export async function loadSecondRtdose(instance: DicomWebInstanceRef): Promise<void> {
  const store = useDoseStore.getState();
  const first = store.first;
  const activeSeriesUID = useVolumeStore.getState().activeSeriesUID;
  if (!first || !activeSeriesUID) {
    store.setSecondError('Load a dose first.');
    return;
  }
  const frameOfReferenceUID = DicomMetadataStore.getFirstImageMetadataForSeries(activeSeriesUID)?.frameOfReferenceUID ?? '';
  secondRequest += 1;
  const request = secondRequest;
  store.setSecondLoading(true);
  const current = () => request === secondRequest && useDoseStore.getState().first === first && useVolumeStore.getState().activeSeriesUID === activeSeriesUID;
  try {
    const buffer = await retrieveDicomWebInstance(instance);
    if (!current()) return;
    const result = await importRtdoseArrayBuffer(buffer, frameOfReferenceUID);
    if (!current()) return;
    if (result.ok) {
      combiner?.cancel();
      useDoseStore.getState().setSecond(result.grid, instance.studyInstanceUID);
      showFirstPlan();
    } else {
      useDoseStore.getState().setSecondError(result.reason);
    }
  } catch (error) {
    if (!current()) return;
    const message = error instanceof Error ? error.message : String(error);
    useDoseStore.getState().setSecondError(`The second RT Dose could not be retrieved: ${message}`);
  }
}

/** After the dose drawn returns to the first dose, its plan is read again. */
function showFirstPlan(): void {
  const { first, grid, firstStudyUID } = useDoseStore.getState();
  if (first && grid === first && firstStudyUID !== null && useDoseStore.getState().plan === null) void loadPlanForDose(first, firstStudyUID);
}

export function removeSecondDose(): void {
  secondRequest += 1;
  combiner?.cancel();
  useDoseStore.getState().removeSecond();
  showFirstPlan();
}

/**
 * Draws the first dose, the second dose, their sum or the second minus the first (SYS-029). A sum or
 * difference is made in a worker; until it arrives the dose drawn does not change, and an answer for
 * a choice that is no longer current is dropped (SRS-068 T4).
 */
export async function chooseView(view: DoseView): Promise<void> {
  const store = useDoseStore.getState();
  const { first, second } = store;
  combiner?.cancel();
  if (!first) return;
  if (view === 'first' || view === 'second') {
    const grid = view === 'first' ? first : second;
    const study = view === 'first' ? store.firstStudyUID : store.secondStudyUID;
    if (!grid) return;
    store.showDose(view, grid);
    if (study !== null) void loadPlanForDose(grid, study);
    return;
  }
  if (!second || !combineWorkerFactory) return;
  combiner ??= new DoseCombineClient(combineWorkerFactory());
  store.setCombination({ status: 'combining', view });
  const result = await combiner.combine(first, second, view);
  if (result === null) return;
  const now = useDoseStore.getState();
  if (now.first !== first || now.second !== second) return;
  if (result.ok) now.showDose(view, result.grid);
  else now.setCombination({ status: 'failed', reason: result.reason });
}

/** Structures of the active image set's active structure set: the ones a DVH can be computed for. */
export function activeStructures(state: { structureSets: StructureSet[]; activeStructureSetId: string | null } = useStructureStore.getState()): Structure[] {
  const { activeSeriesUID } = useVolumeStore.getState();
  const { structureSets, activeStructureSetId } = state;
  const set = structureSets.find((candidate) => candidate.id === activeStructureSetId && candidate.referencedSeriesUID === activeSeriesUID);
  return set?.structures ?? [];
}

/**
 * The structures whose DVH is needed: those shown and those a clinical goal matches by name
 * (SWDD-024), so a goal is evaluated whether or not its structure is shown. Body outlines come
 * last: they take seconds and would keep the others waiting.
 */
export function dvhTargetIds(): string[] {
  const { goals, grid } = useDoseStore.getState();
  // A difference is not a dose: it has no DVH (SYS-029).
  if (grid?.derived?.operation === 'difference') return [];
  const structures = activeStructures();
  const ids = new Set(structures.filter(isPlotted).map((structure) => structure.id));
  for (const goal of goals) {
    const match = matchStructure(goal.structureName, structures);
    if ('structure' in match) ids.add(match.structure.id);
  }
  const targets = structures.filter((structure) => ids.has(structure.id));
  const isOutline = (structure: Structure) => Number(structure.type === 'EXTERNAL');
  return targets.sort((a, b) => isOutline(a) - isOutline(b)).map((structure) => structure.id);
}

/** The structures whose DVH of the compared dose is needed: those shown, as goals are evaluated on the dose shown (SRS-079). */
function comparedTargetIds(): string[] {
  const shown = new Set(activeStructures().filter(isPlotted).map((structure) => structure.id));
  return dvhTargetIds().filter((id) => shown.has(id));
}

/** One dose grid whose DVHs are kept up to date in its own worker (SWDD-027). */
interface DvhLane {
  gridChanged: () => void;
  schedule: (structureId: string, delay: number) => void;
  scheduleMissing: () => void;
  forget: (structureId: string) => void;
  targets: () => string[];
  dispose: () => void;
}

function createDvhLane(workerFactory: () => WorkerLike, of: 'dvh' | 'comparedDvh', gridNow: () => DoseGrid | null, targets: () => string[]): DvhLane {
  let client: DvhClient | null = null;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const ensureClient = () => {
    client ??= new DvhClient(workerFactory(), {
      onResult: (result) => useDoseStore.getState().setDvhEntry(result.structureId, result, of),
      onError: (structureId, _revision, message) => useDoseStore.getState().setDvhEntry(structureId, { status: 'error', message }, of),
    });
    return client;
  };

  const schedule = (structureId: string, delay: number) => {
    if (!gridNow()) return;
    const dose = useDoseStore.getState();
    const revision = dose.bumpRevision(structureId);
    dose.setDvhEntry(structureId, { status: 'recomputing' }, of);
    const pending = timers.get(structureId);
    if (pending) clearTimeout(pending);
    timers.set(structureId, setTimeout(() => {
      timers.delete(structureId);
      const structure = activeStructures().find((candidate) => candidate.id === structureId);
      const series = useVolumeStore.getState().loadedSeries.find((s) => s.seriesUID === useVolumeStore.getState().activeSeriesUID);
      if (!structure || !series || !gridNow()) return;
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

  return {
    targets,
    schedule,
    gridChanged: () => {
      const grid = gridNow();
      // No worker is started to be told that there is no dose.
      if (grid || client) ensureClient().setGrid(grid);
      if (grid) targets().forEach((id) => schedule(id, 0));
    },
    // A target with no DVH entry yet (newly shown, newly matched by a goal after a rename, an added
    // structure, another RTSTRUCT or structure set) is computed now, so no goal is left evaluating.
    scheduleMissing: () => {
      if (!gridNow()) return;
      const entries = useDoseStore.getState()[of];
      targets().filter((id) => !entries[id]).forEach((id) => schedule(id, 0));
    },
    // A structure edited or removed while its DVH is not needed: the old result must not come back with it.
    forget: (structureId) => {
      clearTimeout(timers.get(structureId));
      timers.delete(structureId);
      client?.forget(structureId);
      useDoseStore.getState().dropDvhEntry(structureId, of);
    },
    dispose: () => {
      timers.forEach((timer) => clearTimeout(timer));
      client?.dispose();
      client = null;
    },
  };
}

/** The grid whose DVHs belong to the dose shown; a difference is not a dose and is never given to the DVH worker (SWDD-027). */
function shownDvhGrid(state = useDoseStore.getState()): DoseGrid | null {
  return state.grid?.derived?.operation === 'difference' ? null : state.grid;
}

/**
 * Keeps the doses and their DVHs in step with the workspace: clears the dose when the image set
 * changes, posts each grid to its worker, and recomputes a target structure's DVH when its
 * contours change (SWDD-023, SWDD-024). Call once at startup; returns the uninstaller.
 */
export function installDoseReview(workerFactory: () => WorkerLike = createDvhWorker, makeCombineWorker: () => CombineWorkerLike = createDoseCombineWorker): () => void {
  combineWorkerFactory = makeCombineWorker;
  const shown = createDvhLane(workerFactory, 'dvh', shownDvhGrid, dvhTargetIds);
  const compared = createDvhLane(workerFactory, 'comparedDvh', () => comparedGrid(useDoseStore.getState()), comparedTargetIds);
  const lanes = [shown, compared];

  const unsubscribeVolume = useVolumeStore.subscribe((state, previous) => {
    if (state.activeSeriesUID !== previous.activeSeriesUID) {
      unloadDose();
      unloadPlan();
    }
  });

  const unsubscribeDose = useDoseStore.subscribe((state, previous) => {
    if (state.grid !== previous.grid) shown.gridChanged();
    else if (state.goals !== previous.goals) shown.scheduleMissing();
    if (state.first !== previous.first || state.second !== previous.second || state.view !== previous.view) {
      if (comparedGrid(state) !== comparedGrid(previous)) compared.gridChanged();
    }
  });

  const unsubscribeStructures = useStructureStore.subscribe((state, previous) => {
    if (state.structureSets === previous.structureSets && state.activeStructureSetId === previous.activeStructureSetId) return;
    if (!useDoseStore.getState().grid) return;
    // Ids come from ROI numbers, so another structure set can have the same id for another structure.
    const now = new Map(activeStructures(state).map((structure) => [structure.id, structure]));
    const changed = activeStructures(previous).filter((before) => now.get(before.id)?.contours !== before.contours);
    for (const lane of lanes) {
      const targets = new Set(lane.targets());
      for (const { id } of changed) {
        if (targets.has(id)) lane.schedule(id, RECOMPUTE_DEBOUNCE_MS);
        else lane.forget(id);
      }
      lane.scheduleMissing();
    }
  });

  return () => {
    unsubscribeVolume();
    unsubscribeDose();
    unsubscribeStructures();
    lanes.forEach((lane) => lane.dispose());
    combiner?.dispose();
    combiner = null;
    combineWorkerFactory = null;
  };
}
