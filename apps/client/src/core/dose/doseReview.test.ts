import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClinicalGoal, ContourSlice, Structure, StructureSet } from '@contourlab/shared-types';
import { useDoseStore, isDvhResult, DEFAULT_ISODOSE_LEVELS } from '../store/doseStore';
import { useStructureStore } from '../store/structureStore';
import { useVolumeStore, type LoadedSeries } from '../store/volumeStore';
import { computeDvh } from './dvh';
import { DvhClient, type WorkerLike } from './dvhClient';
import type { DvhWorkerRequest, DvhWorkerResponse } from './dvhWorker';
import { evaluateGoal } from './clinicalGoals';
import { activeStructures, dvhTargetIds, installDoseReview, loadPlanForDose, loadRtdose } from './doseReview';
import { makeTestPlanMetadata } from './testRtplan';
import { makeTestGrid } from './testDoseGrid';

const retrieve = vi.fn();
const importDose = vi.fn();
const findPlan = vi.fn();
vi.mock('../dicom/dicomWebClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../dicom/dicomWebClient')>()),
  retrieveDicomWebInstance: (...args: unknown[]) => retrieve(...args),
  findRtplanMetadata: (...args: unknown[]) => findPlan(...args),
}));
vi.mock('./rtdoseImport', () => ({ importRtdoseArrayBuffer: (...args: unknown[]) => importDose(...args) }));
vi.mock('../dicom/DicomMetadataStore', () => ({
  DicomMetadataStore: { getFirstImageMetadataForSeries: () => ({ frameOfReferenceUID: '1.2.3.for' }) },
}));

/** Runs computeDvh in-process, as the real worker would. */
class FakeWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<DvhWorkerResponse>) => void) | null = null;
  grid: Parameters<typeof computeDvh>[0] | null = null;
  posted: DvhWorkerRequest[] = [];
  transfers: Transferable[][] = [];
  postMessage(message: DvhWorkerRequest, transfer: Transferable[] = []) {
    this.posted.push(message);
    this.transfers.push(transfer);
    if (message.type === 'grid') this.grid = message.grid;
    else if (this.grid) this.onmessage?.({ data: { type: 'result', result: computeDvh(this.grid, message.input) } } as MessageEvent<DvhWorkerResponse>);
  }
  terminate() {}
}

function square(z: number, size: number): ContourSlice {
  return { slicePosition: z, isClosed: true, points: new Float32Array([1, 1, z, 1 + size, 1, z, 1 + size, 1 + size, z, 1, 1 + size, z]) } as ContourSlice;
}

function setupWorkspace() {
  const structure: Structure = { id: 'ptv', name: 'PTV', type: 'PTV', color: [255, 0, 0], contours: [1, 2].map((z) => square(z, 2)), isVisible: true };
  const set: StructureSet = { id: 'ss', label: 'Set', referencedSeriesUID: 'series-a', structures: [structure], version: 1 } as StructureSet;
  useStructureStore.setState({ structureSets: [set], activeStructureSetId: 'ss', activeStructureId: null });
  useVolumeStore.setState({
    loadedSeries: [{
      seriesUID: 'series-a',
      volume: { dimensions: [8, 8, 4], spacing: [1, 1, 1], origin: [0, 0, 0], directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1] },
      series: { instances: [0, 1, 2, 3].map((z) => ({ sopInstanceUID: `i${z}`, imagePositionZ: z, sliceLocation: z })) },
    } as unknown as LoadedSeries],
    activeSeriesUID: 'series-a',
  });
}

let uninstall: () => void = () => {};
let worker: FakeWorker;

beforeEach(() => {
  vi.useFakeTimers();
  useDoseStore.getState().clear();
  useDoseStore.setState({ revisions: {}, goals: [] });
  setupWorkspace();
  worker = new FakeWorker();
  uninstall = installDoseReview(() => worker);
});

afterEach(() => {
  uninstall();
  vi.useRealTimers();
});

describe('dose loading', () => {
  it('a newly loaded dose uses the default settings @links:SRS-060 @testing:T6', () => {
    useDoseStore.getState().setGrid(makeTestGrid());
    useDoseStore.setState({ referenceDoseGy: 60, opacity: 0.9, thresholdFraction: 0.3, isodoseLevels: [50] });
    useDoseStore.getState().setGrid(makeTestGrid({ sopInstanceUID: 'second' }));
    const state = useDoseStore.getState();
    expect(state.referenceDoseGy).toBeNull();
    expect(state.opacity).toBe(0.5);
    expect(state.thresholdFraction).toBe(0.1);
    expect(state.isodoseLevels).toEqual(DEFAULT_ISODOSE_LEVELS);
    expect(DEFAULT_ISODOSE_LEVELS).toEqual([95, 80, 50, 30]);
  });

  it('loading a second dose replaces the first @links:SRS-059 @testing:T2', async () => {
    retrieve.mockResolvedValue(new ArrayBuffer(8));
    importDose.mockResolvedValueOnce({ ok: true, grid: makeTestGrid({ sopInstanceUID: 'first' }) });
    await loadRtdose({ studyInstanceUID: 's', seriesInstanceUID: 'd', sopInstanceUID: 'first' });
    expect(useDoseStore.getState().grid?.sopInstanceUID).toBe('first');
    importDose.mockResolvedValueOnce({ ok: true, grid: makeTestGrid({ sopInstanceUID: 'second' }) });
    await loadRtdose({ studyInstanceUID: 's', seriesInstanceUID: 'd', sopInstanceUID: 'second' });
    expect(useDoseStore.getState().grid?.sopInstanceUID).toBe('second');
    expect(importDose).toHaveBeenLastCalledWith(expect.any(ArrayBuffer), '1.2.3.for');
    // The worker was given the second grid too.
    const lastGrid = worker.posted.filter((m) => m.type === 'grid').at(-1);
    expect(lastGrid?.type === 'grid' && lastGrid.grid?.sopInstanceUID).toBe('second');
  });

  it('records the refusal reason', async () => {
    retrieve.mockResolvedValue(new ArrayBuffer(8));
    importDose.mockResolvedValueOnce({ ok: false, reason: 'The dose has a different frame of reference.' });
    await loadRtdose({ studyInstanceUID: 's', seriesInstanceUID: 'd', sopInstanceUID: 'x' });
    expect(useDoseStore.getState().grid).toBeNull();
    expect(useDoseStore.getState().loadError).toMatch(/different frame of reference/);
  });

  it('unloading, or opening another image set, removes the dose @links:SRS-059 @testing:T4', () => {
    useDoseStore.getState().setGrid(makeTestGrid());
    useDoseStore.getState().clear();
    expect(useDoseStore.getState().grid).toBeNull();
    useDoseStore.getState().setGrid(makeTestGrid());
    useVolumeStore.setState({ activeSeriesUID: 'series-b' });
    expect(useDoseStore.getState().grid).toBeNull();
  });
});

describe('plan of the loaded dose', () => {
  const planReason = () => {
    const plan = useDoseStore.getState().plan;
    return plan?.status === 'none' ? plan.reason : `status ${plan?.status ?? 'null'}`;
  };

  it('@links:SYS-027 @testing:T2 shows no plan, with the reason, when the dose names none, the plan is missing, unreadable or of another frame', async () => {
    const named = () => makeTestGrid({ referencedPlanSopInstanceUID: '1.2.3.plan' });
    let grid = makeTestGrid();
    useDoseStore.getState().setGrid(grid);
    await loadPlanForDose(grid, 'study');
    expect(planReason()).toBe('The dose names no RT Plan.');
    expect(findPlan).not.toHaveBeenCalled();

    grid = named();
    useDoseStore.getState().setGrid(grid);
    findPlan.mockResolvedValueOnce(null);
    await loadPlanForDose(grid, 'study');
    expect(planReason()).toContain('not in this study');
    expect(findPlan).toHaveBeenLastCalledWith('study', '1.2.3.plan');

    grid = named();
    useDoseStore.getState().setGrid(grid);
    findPlan.mockRejectedValueOnce(new Error('Failed to query RT Plan metadata (500)'));
    await loadPlanForDose(grid, 'study');
    expect(planReason()).toBe('The RT Plan could not be read: Failed to query RT Plan metadata (500)');

    grid = named();
    useDoseStore.getState().setGrid(grid);
    findPlan.mockResolvedValueOnce(makeTestPlanMetadata({ frameOfReferenceUID: '9.9.9' }));
    await loadPlanForDose(grid, 'study');
    expect(planReason()).toContain('different frame of reference');
  });

  it('loads the plan the dose names after the dose itself', async () => {
    retrieve.mockResolvedValue(new ArrayBuffer(8));
    importDose.mockResolvedValueOnce({ ok: true, grid: makeTestGrid({ referencedPlanSopInstanceUID: '1.2.3.plan' }) });
    findPlan.mockResolvedValueOnce(makeTestPlanMetadata());
    await loadRtdose({ studyInstanceUID: 'study', seriesInstanceUID: 'd', sopInstanceUID: 'x' });
    await vi.waitFor(() => expect(useDoseStore.getState().plan?.status).toBe('loaded'));
    const plan = useDoseStore.getState().plan;
    expect(plan?.status === 'loaded' && plan.plan.label).toBe('PLAN1');
  });

  it('@links:SRS-065 @testing:T1 goes with its dose: replaced by the next dose, removed on unload or image set change, never applied to a later dose', async () => {
    const first = makeTestGrid({ sopInstanceUID: 'first', referencedPlanSopInstanceUID: 'plan-a' });
    useDoseStore.getState().setGrid(first);
    findPlan.mockResolvedValueOnce(makeTestPlanMetadata({ sopInstanceUID: 'plan-a' }));
    await loadPlanForDose(first, 'study');
    useDoseStore.getState().setReferenceDoseGy(60, { planLabel: 'PLAN1', targetDescription: 'PTV' });

    // A slow read for the first dose resolves after the second dose was loaded: it is dropped.
    let resolveSlow: (value: unknown) => void = () => {};
    findPlan.mockImplementationOnce(() => new Promise((resolve) => { resolveSlow = resolve; }));
    const slow = loadPlanForDose(first, 'study');
    const second = makeTestGrid({ sopInstanceUID: 'second' });
    useDoseStore.getState().setGrid(second);
    expect(useDoseStore.getState().plan).toBeNull();
    expect(useDoseStore.getState().referenceSource).toBeNull();
    await loadPlanForDose(second, 'study');
    resolveSlow(makeTestPlanMetadata({ sopInstanceUID: 'plan-a' }));
    await slow;
    expect(planReason()).toBe('The dose names no RT Plan.');

    useDoseStore.getState().clear();
    expect(useDoseStore.getState().plan).toBeNull();

    const third = makeTestGrid({ sopInstanceUID: 'third', referencedPlanSopInstanceUID: 'plan-a' });
    useDoseStore.getState().setGrid(third);
    findPlan.mockResolvedValueOnce(makeTestPlanMetadata({ sopInstanceUID: 'plan-a' }));
    await loadPlanForDose(third, 'study');
    expect(useDoseStore.getState().plan?.status).toBe('loaded');
    useVolumeStore.setState({ activeSeriesUID: 'series-b' });
    expect(useDoseStore.getState().plan).toBeNull();
  });
});

describe('DVH recomputation', () => {
  it('recomputes the edited structure after a contour edit @links:SYS-025 @testing:T4', () => {
    useDoseStore.getState().setGrid(makeTestGrid({ dimensions: [8, 8, 4], dose: ([x]) => x }));
    vi.advanceTimersByTime(0);
    const before = useDoseStore.getState().dvh.ptv;
    expect(isDvhResult(before) && before.insideVolumeCc).toBeCloseTo(8 / 1000, 9);

    useStructureStore.getState().updateStructure('ss', 'ptv', { contours: [1, 2].map((z) => square(z, 4)) });
    expect(useDoseStore.getState().dvh.ptv).toEqual({ status: 'recomputing' });
    vi.advanceTimersByTime(300);
    const after = useDoseStore.getState().dvh.ptv;
    expect(isDvhResult(after) && after.insideVolumeCc).toBeCloseTo(32 / 1000, 9);
    expect(isDvhResult(after) && after.revision).toBeGreaterThan(isDvhResult(before) ? before.revision : 0);
  });

  it('computes the structures shown, body outlines last, and a hidden one when it is shown @links:SRS-062 @testing:T10', () => {
    const contours = [1, 2].map((z) => square(z, 2));
    const add = (id: string, type: Structure['type'], isVisible: boolean) => useStructureStore.getState().addStructure('ss', { id, name: id, type, color: [0, 0, 0], contours, isVisible });
    useStructureStore.getState().updateStructure('ss', 'ptv', { type: 'EXTERNAL' });
    add('cord', 'OAR', true);
    add('lung', 'OAR', false);
    useDoseStore.getState().setGrid(makeTestGrid({ dimensions: [8, 8, 4], dose: ([x]) => x }));
    expect(dvhTargetIds()).toEqual(['cord', 'ptv']);
    vi.advanceTimersByTime(0);
    expect(Object.keys(useDoseStore.getState().dvh).sort()).toEqual(['cord', 'ptv']);
    useStructureStore.getState().updateStructure('ss', 'lung', { isVisible: true });
    vi.advanceTimersByTime(0);
    expect(isDvhResult(useDoseStore.getState().dvh.lung)).toBe(true);
  });

  it('does not show the old curve of a structure that was edited while hidden @links:SRS-062 @testing:T10', () => {
    useDoseStore.getState().setGrid(makeTestGrid({ dimensions: [8, 8, 4], dose: ([x]) => x }));
    vi.advanceTimersByTime(0);
    const update = (patch: Partial<Structure>) => useStructureStore.getState().updateStructure('ss', 'ptv', patch);
    update({ isVisible: false });
    update({ contours: [1, 2].map((z) => square(z, 4)) });
    update({ isVisible: true });
    expect(useDoseStore.getState().dvh.ptv).toEqual({ status: 'recomputing' });
    vi.advanceTimersByTime(300);
    const after = useDoseStore.getState().dvh.ptv;
    expect(isDvhResult(after) && after.insideVolumeCc).toBeCloseTo(32 / 1000, 9);
  });
});

describe('clinical goals', () => {
  // PTV is 2×2 voxels on two slices with dose = x: four voxels at 1 Gy and four at 2 Gy.
  const maxGoal: ClinicalGoal = { id: 'g', structureName: 'ptv', kind: 'max', comparison: 'at-most', limit: { value: 2.5, unit: 'Gy' } };
  const verdict = () => {
    const { goals, dvh, referenceDoseGy } = useDoseStore.getState();
    return evaluateGoal(goals[0], activeStructures(), dvh, referenceDoseGy);
  };

  it('computes the DVH of a goal structure that is hidden @links:SRS-063 @testing:T5', () => {
    useStructureStore.getState().updateStructure('ss', 'ptv', { isVisible: false });
    useDoseStore.getState().addGoal(maxGoal);
    useDoseStore.getState().setGrid(makeTestGrid({ dimensions: [8, 8, 4], dose: ([x]) => x }));
    vi.advanceTimersByTime(0);
    expect(verdict()).toEqual({ status: 'pass', achieved: { value: 2, unit: 'Gy' } });
  });

  it('shows the goal as evaluating after a contour edit until the new verdict @links:SYS-026 @testing:T4', () => {
    useDoseStore.getState().setGrid(makeTestGrid({ dimensions: [8, 8, 4], dose: ([x]) => x }));
    useDoseStore.getState().addGoal(maxGoal);
    vi.advanceTimersByTime(0);
    expect(verdict().status).toBe('pass');
    useStructureStore.getState().updateStructure('ss', 'ptv', { contours: [1, 2].map((z) => square(z, 4)) });
    expect(verdict().status).toBe('evaluating');
    vi.advanceTimersByTime(300);
    expect(verdict()).toEqual({ status: 'fail', achieved: { value: 4, unit: 'Gy' } });
  });

  it('keeps the goals when another dose is loaded and when another image set is opened @links:SRS-064 @testing:T5', () => {
    useDoseStore.getState().addGoal(maxGoal);
    useDoseStore.getState().setGrid(makeTestGrid());
    useDoseStore.getState().setGrid(makeTestGrid({ sopInstanceUID: 'second' }));
    expect(useDoseStore.getState().goals).toEqual([maxGoal]);
    useVolumeStore.setState({ activeSeriesUID: 'series-b' });
    expect(useDoseStore.getState().grid).toBeNull();
    expect(useDoseStore.getState().goals).toEqual([maxGoal]);
  });

  it('computes a structure a goal comes to match after a rename or a structure set switch, so no goal stays evaluating', () => {
    useDoseStore.getState().setGrid(makeTestGrid({ dimensions: [8, 8, 4], dose: ([x]) => x }));
    useDoseStore.getState().addGoal({ ...maxGoal, structureName: 'CTV' });
    vi.advanceTimersByTime(0);
    expect(verdict().status).toBe('not-evaluated');
    useStructureStore.getState().updateStructure('ss', 'ptv', { name: 'CTV' });
    vi.advanceTimersByTime(0);
    expect(verdict().status).toBe('pass');

    const other: Structure = { id: 'ctv2', name: 'ctv', type: 'CTV', color: [0, 0, 255], contours: [1, 2].map((z) => square(z, 4)), isVisible: true };
    const set2 = { id: 'ss2', label: 'Other', referencedSeriesUID: 'series-a', structures: [other], version: 1 } as StructureSet;
    useStructureStore.setState((state) => ({ structureSets: [...state.structureSets, set2] }));
    useStructureStore.setState({ activeStructureSetId: 'ss2' });
    vi.advanceTimersByTime(0);
    expect(verdict()).toEqual({ status: 'fail', achieved: { value: 4, unit: 'Gy' } });
  });
});

describe('DvhClient', () => {
  it('drops a result for a revision that is no longer current and transfers a copy of the grid', () => {
    const posted: DvhWorkerRequest[] = [];
    const transfers: Transferable[][] = [];
    const fake: WorkerLike = { onmessage: null, postMessage: (m, t = []) => { posted.push(m); transfers.push(t); }, terminate: () => {} };
    const onResult = vi.fn();
    const client = new DvhClient(fake, { onResult, onError: vi.fn() });
    const grid = makeTestGrid();
    client.setGrid(grid);
    const sent = posted[0];
    expect(sent.type === 'grid' && sent.grid?.doseGy).not.toBe(grid.doseGy);
    expect(transfers[0]).toHaveLength(1);

    const input = { structureId: 'a', contours: [], volume: { dimensions: [1, 1, 1], spacing: [1, 1, 1], origin: [0, 0, 0], directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1] }, slicePositions: [] } as never as Parameters<DvhClient['compute']>[0];
    client.compute({ ...input, revision: 1 });
    client.compute({ ...input, revision: 2 });
    const reply = (revision: number) => fake.onmessage?.({ data: { type: 'result', result: { structureId: 'a', revision } } } as MessageEvent<DvhWorkerResponse>);
    reply(1);
    expect(onResult).not.toHaveBeenCalled();
    reply(2);
    expect(onResult).toHaveBeenCalledTimes(1);
  });
});
