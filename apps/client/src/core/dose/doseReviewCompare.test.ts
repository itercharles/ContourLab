import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClinicalGoal, ContourSlice, Structure, StructureSet } from '@contourlab/shared-types';
import { useDoseStore, isDvhResult } from '../store/doseStore';
import { useStructureStore } from '../store/structureStore';
import { useVolumeStore, type LoadedSeries } from '../store/volumeStore';
import { evaluateGoal } from './clinicalGoals';
import { combineDoses } from './doseCombine';
import type { CombineWorkerLike } from './doseCombineClient';
import type { DoseCombineRequest } from './doseCombineWorker';
import { computeDvh } from './dvh';
import { comparisonRefusal } from './dvhComparison';
import type { WorkerLike } from './dvhClient';
import type { DvhWorkerRequest, DvhWorkerResponse } from './dvhWorker';
import { activeStructures, chooseView, installDoseReview, loadRtdose, loadSecondRtdose, removeSecondDose, unloadDose } from './doseReview';
import { makeTestGrid } from './testDoseGrid';
import { makeTestPlanMetadata } from './testRtplan';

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

class FakeDvhWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<DvhWorkerResponse>) => void) | null = null;
  grid: Parameters<typeof computeDvh>[0] | null = null;
  posted: DvhWorkerRequest[] = [];
  postMessage(message: DvhWorkerRequest) {
    this.posted.push(message);
    if (message.type === 'grid') this.grid = message.grid;
    else if (this.grid) this.onmessage?.({ data: { type: 'result', result: computeDvh(this.grid, message.input) } } as MessageEvent<DvhWorkerResponse>);
    else this.onmessage?.({ data: { type: 'error', structureId: message.input.structureId, revision: message.input.revision, message: 'No dose is loaded.' } } as MessageEvent<DvhWorkerResponse>);
  }
  terminate() {}
}

/** Holds each request until the test answers it, so a late answer can be staged. */
class FakeCombineWorker implements CombineWorkerLike {
  onmessage: CombineWorkerLike['onmessage'] = null;
  onerror: CombineWorkerLike['onerror'] = null;
  requests: DoseCombineRequest[] = [];
  postMessage(message: DoseCombineRequest) { this.requests.push(message); }
  answer(index = this.requests.length - 1) {
    const { token, first, second, operation } = this.requests[index];
    this.onmessage?.({ data: { token, result: combineDoses(first, second, operation) } } as never);
  }
  fail(message: string) { this.onerror?.({ message } as ErrorEvent); }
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

const grid = (sop: string, gy: number, extra = {}) => makeTestGrid({ dimensions: [8, 8, 4], dose: () => gy, sopInstanceUID: sop, description: sop, ...extra });
const ref = (sop: string) => ({ studyInstanceUID: 'study', seriesInstanceUID: 'ser', sopInstanceUID: sop });

let uninstall: () => void = () => {};
let dvhWorker: FakeDvhWorker;
/** Every DVH worker started: the first for the dose shown, the next for the dose compared with it. */
let dvhWorkers: FakeDvhWorker[];
let combineWorker: FakeCombineWorker;

beforeEach(() => {
  vi.useFakeTimers();
  retrieve.mockReset();
  importDose.mockReset();
  findPlan.mockReset();
  retrieve.mockResolvedValue(new ArrayBuffer(8));
  useDoseStore.getState().clear();
  useDoseStore.setState({ revisions: {}, goals: [] });
  setupWorkspace();
  dvhWorker = new FakeDvhWorker();
  dvhWorkers = [];
  combineWorker = new FakeCombineWorker();
  uninstall = installDoseReview(() => {
    dvhWorkers.push(dvhWorkers.length === 0 ? dvhWorker : new FakeDvhWorker());
    return dvhWorkers[dvhWorkers.length - 1];
  }, () => combineWorker);
});

afterEach(() => {
  uninstall();
  vi.useRealTimers();
});

async function loadBoth(plan?: { first?: string; second?: string }) {
  importDose.mockResolvedValueOnce({ ok: true, grid: grid('first', 2, { referencedPlanSopInstanceUID: plan?.first ?? null }) });
  await loadRtdose(ref('first'));
  importDose.mockResolvedValueOnce({ ok: true, grid: grid('second', 3, { referencedPlanSopInstanceUID: plan?.second ?? null }) });
  await loadSecondRtdose(ref('second'));
}

describe('second dose', () => {
  it('@links:SRS-067 @testing:T1 a refused second dose is shown beside the list, with the reason', async () => {
    await loadBoth();
    importDose.mockResolvedValueOnce({ ok: false, reason: 'The dose is in relative units.' });
    await loadSecondRtdose(ref('relative'));
    expect(useDoseStore.getState().secondError).toBe('The dose is in relative units.');
    expect(importDose).toHaveBeenLastCalledWith(expect.any(ArrayBuffer), '1.2.3.for');
  });

  it('@links:SRS-067 @testing:T2 a failed second dose leaves the first dose, its DVH and the view unchanged', async () => {
    importDose.mockResolvedValueOnce({ ok: true, grid: grid('first', 2) });
    await loadRtdose(ref('first'));
    await vi.advanceTimersByTimeAsync(10);
    const before = useDoseStore.getState();
    importDose.mockResolvedValueOnce({ ok: false, reason: 'refused' });
    await loadSecondRtdose(ref('x'));
    const after = useDoseStore.getState();
    expect(after.grid).toBe(before.grid);
    expect(after.first).toBe(before.first);
    expect(after.view).toBe('first');
    expect(after.dvh).toBe(before.dvh);
    expect(after.loading).toBe(false);
    retrieve.mockRejectedValueOnce(new Error('network down'));
    await loadSecondRtdose(ref('y'));
    expect(useDoseStore.getState().secondError).toMatch(/network down/);
    expect(useDoseStore.getState().grid).toBe(before.grid);
  });

  it('@links:SRS-067 @testing:T3 a new second dose replaces the previous, removal returns to the first, and a new first, unload or another image set remove it', async () => {
    await loadBoth();
    expect(useDoseStore.getState().second?.sopInstanceUID).toBe('second');
    importDose.mockResolvedValueOnce({ ok: true, grid: grid('third', 4) });
    await loadSecondRtdose(ref('third'));
    expect(useDoseStore.getState().second?.sopInstanceUID).toBe('third');

    await chooseView('second');
    expect(useDoseStore.getState().view).toBe('second');
    removeSecondDose();
    expect(useDoseStore.getState().second).toBeNull();
    expect(useDoseStore.getState().view).toBe('first');
    expect(useDoseStore.getState().grid?.sopInstanceUID).toBe('first');

    await loadBoth();
    importDose.mockResolvedValueOnce({ ok: true, grid: grid('other-first', 2) });
    await loadRtdose(ref('other-first'));
    expect(useDoseStore.getState().second).toBeNull();

    await loadBoth();
    unloadDose();
    expect(useDoseStore.getState().first).toBeNull();
    expect(useDoseStore.getState().second).toBeNull();

    await loadBoth();
    useVolumeStore.setState({ activeSeriesUID: 'series-b' });
    expect(useDoseStore.getState().first).toBeNull();
    expect(useDoseStore.getState().second).toBeNull();
  });

  it('@links:SRS-067 @testing:T4 a second dose that arrives after another was asked for, or after the first was replaced, is not kept', async () => {
    importDose.mockResolvedValueOnce({ ok: true, grid: grid('first', 2) });
    await loadRtdose(ref('first'));
    let release: (value: ArrayBuffer) => void = () => {};
    retrieve.mockReturnValueOnce(new Promise<ArrayBuffer>((resolve) => { release = resolve; }));
    const slow = loadSecondRtdose(ref('slow'));
    importDose.mockResolvedValueOnce({ ok: true, grid: grid('fast', 3) });
    await loadSecondRtdose(ref('fast'));
    importDose.mockResolvedValueOnce({ ok: true, grid: grid('late', 5) });
    release(new ArrayBuffer(8));
    await slow;
    expect(useDoseStore.getState().second?.sopInstanceUID).toBe('fast');

    retrieve.mockReturnValueOnce(new Promise<ArrayBuffer>((resolve) => { release = resolve; }));
    const stale = loadSecondRtdose(ref('stale'));
    importDose.mockResolvedValueOnce({ ok: true, grid: grid('first-2', 2) });
    await loadRtdose(ref('first-2'));
    importDose.mockResolvedValueOnce({ ok: true, grid: grid('stale', 9) });
    release(new ArrayBuffer(8));
    await stale;
    expect(useDoseStore.getState().second).toBeNull();
  });
});

describe('no dose is formed unasked', () => {
  it('@links:SYS-024 @testing:T6 loading a dose or choosing a second dose forms none: the dose shown keeps the repository values until a sum is chosen', async () => {
    const stored = grid('first', 2);
    importDose.mockResolvedValueOnce({ ok: true, grid: stored });
    await loadRtdose(ref('first'));
    expect(useDoseStore.getState().grid).toBe(stored);
    expect(useDoseStore.getState().grid?.derived).toBeNull();
    importDose.mockResolvedValueOnce({ ok: true, grid: grid('second', 3) });
    await loadSecondRtdose(ref('second'));
    expect(useDoseStore.getState().grid).toBe(stored);
    expect(combineWorker.requests).toHaveLength(0);
    const pending = chooseView('sum');
    combineWorker.answer();
    await pending;
    expect(useDoseStore.getState().grid?.derived?.operation).toBe('sum');
    expect(useDoseStore.getState().first).toBe(stored);
    expect(Array.from(stored.doseGy).every((value) => value === 2)).toBe(true);
  });
});

describe('the dose shown', () => {
  it('@links:SRS-068 @testing:T4 the dose drawn does not change until the combination arrives, and a late answer for another choice is dropped', async () => {
    await loadBoth();
    const pending = chooseView('sum');
    expect(useDoseStore.getState().combination).toEqual({ status: 'combining', view: 'sum' });
    expect(useDoseStore.getState().grid?.sopInstanceUID).toBe('first');
    await chooseView('second');
    combineWorker.answer(0);
    await pending;
    expect(useDoseStore.getState().view).toBe('second');
    expect(useDoseStore.getState().grid?.sopInstanceUID).toBe('second');
    expect(useDoseStore.getState().combination).toEqual({ status: 'idle' });
  });

  it('@links:SRS-068 @testing:T4 a failed combination leaves the dose shown and gives the reason', async () => {
    await loadBoth();
    const pending = chooseView('sum');
    combineWorker.fail('out of memory');
    await pending;
    const state = useDoseStore.getState();
    expect(state.grid?.sopInstanceUID).toBe('first');
    expect(state.combination).toMatchObject({ status: 'failed' });
    expect(state.combination.status === 'failed' && state.combination.reason).toMatch(/out of memory/);
  });

  it('@links:SYS-029 @testing:T2 the DVH and statistics of a sum equal those of the independent analytic sum', async () => {
    await loadBoth();
    const pending = chooseView('sum');
    combineWorker.answer();
    await pending;
    await vi.advanceTimersByTimeAsync(10);
    const state = useDoseStore.getState();
    expect(state.view).toBe('sum');
    expect(state.grid?.derived?.operation).toBe('sum');
    const entry = state.dvh.ptv;
    if (!isDvhResult(entry) || !entry.stats) throw new Error('no DVH for the sum');
    // 2 Gy + 3 Gy everywhere: every statistic is 5 Gy.
    expect(entry.complete).toBe(true);
    for (const value of Object.values(entry.stats)) expect(Math.abs(value - 5)).toBeLessThan(0.05);
  });

  it('@links:SYS-029 @testing:T3 a structure outside the region both doses cover is marked incomplete with the share outside', async () => {
    importDose.mockResolvedValueOnce({ ok: true, grid: grid('first', 2) });
    await loadRtdose(ref('first'));
    // The second dose covers x >= 2: a structure at x 1..3 is partly outside the combined region.
    importDose.mockResolvedValueOnce({ ok: true, grid: makeTestGrid({ dimensions: [6, 8, 4], origin: [2, 0, 0], dose: () => 3, sopInstanceUID: 'second', description: 'second' }) });
    await loadSecondRtdose(ref('second'));
    const pending = chooseView('sum');
    combineWorker.answer();
    await pending;
    await vi.advanceTimersByTimeAsync(10);
    const entry = useDoseStore.getState().dvh.ptv;
    if (!isDvhResult(entry)) throw new Error('no DVH');
    expect(entry.complete).toBe(false);
    expect(entry.outsideFraction).toBeGreaterThan(0.2);
    expect(entry.stats && entry.stats.min).toBeGreaterThan(4.9);
  });

  it('@links:SYS-029 @testing:T5 a difference is never given to the DVH worker and has no DVH', async () => {
    await loadBoth();
    const pending = chooseView('difference');
    combineWorker.answer();
    await pending;
    await vi.advanceTimersByTimeAsync(400);
    const state = useDoseStore.getState();
    expect(state.view).toBe('difference');
    expect(state.grid?.minDoseGy).toBeCloseTo(1, 5);
    expect(state.dvh).toEqual({});
    const lastGrid = dvhWorker.posted.filter((m) => m.type === 'grid').at(-1);
    expect(lastGrid?.type === 'grid' && lastGrid.grid).toBeNull();
    const errors = Object.values(state.dvh).filter((e) => !isDvhResult(e) && 'status' in e && e.status === 'error');
    expect(errors).toEqual([]);
  });

  it('@links:SRS-069 @testing:T3 changing the dose shown keeps the display settings and goals, clears the reference dose and marks the DVH as recomputing', async () => {
    await loadBoth();
    useDoseStore.setState({ referenceDoseGy: 60, referenceSource: { planLabel: 'Plan', targetDescription: 'PTV' }, opacity: 0.9, thresholdFraction: 0.3, isodoseLevels: [50, 20] });
    useDoseStore.getState().addGoal({ id: 'g', structureName: 'PTV', kind: 'mean', comparison: 'at-least', limit: 1, unit: 'Gy' } as never);
    await chooseView('second');
    const state = useDoseStore.getState();
    expect(state.referenceDoseGy).toBeNull();
    expect(state.referenceSource).toBeNull();
    expect(state.opacity).toBe(0.9);
    expect(state.thresholdFraction).toBe(0.3);
    expect(state.isodoseLevels).toEqual([50, 20]);
    expect(state.goals).toHaveLength(1);
    expect(state.dvh.ptv).toEqual({ status: 'recomputing' });
    await vi.advanceTimersByTimeAsync(10);
    expect(isDvhResult(useDoseStore.getState().dvh.ptv)).toBe(true);
  });

  it('@links:SYS-029 @testing:T6 a sum shows no plan and the first and second dose each read their own', async () => {
    findPlan.mockResolvedValue(makeTestPlanMetadata());
    await loadBoth({ first: 'plan-a', second: 'plan-b' });
    await vi.advanceTimersByTimeAsync(0);
    expect(useDoseStore.getState().plan?.status).toBe('loaded');
    const pending = chooseView('sum');
    combineWorker.answer();
    await pending;
    const plan = useDoseStore.getState().plan;
    expect(plan?.status === 'none' && plan.reason).toMatch(/no single plan/);
    findPlan.mockClear();
    await chooseView('second');
    await vi.advanceTimersByTimeAsync(0);
    expect(findPlan).toHaveBeenLastCalledWith('study', 'plan-b');
    await chooseView('first');
    await vi.advanceTimersByTimeAsync(0);
    expect(findPlan).toHaveBeenLastCalledWith('study', 'plan-a');
  });
});

describe('the DVHs of two doses together', () => {
  const settle = () => vi.advanceTimersByTimeAsync(400);
  const mean = (of: 'dvh' | 'comparedDvh') => {
    const entry = useDoseStore.getState()[of].ptv;
    return isDvhResult(entry) ? entry.stats?.mean : entry?.status;
  };
  const setPtv = (change: Partial<Structure>) =>
    useStructureStore.setState((s) => ({ structureSets: s.structureSets.map((set) => ({ ...set, structures: set.structures.map((structure) => ({ ...structure, ...change })) })) }));

  it('@links:SRS-079 @testing:T3 each dose has the values of its own grid, whichever is shown', async () => {
    await loadBoth();
    await settle();
    expect([mean('dvh'), mean('comparedDvh')]).toEqual([2, 3]);
    // One worker holds one grid.
    expect(dvhWorkers.map((worker) => worker.grid?.sopInstanceUID)).toEqual(['first', 'second']);
    await chooseView('second');
    expect([mean('dvh'), mean('comparedDvh')]).toEqual(['recomputing', 'recomputing']);
    await settle();
    expect([mean('dvh'), mean('comparedDvh')]).toEqual([3, 2]);
  });

  it('@links:SYS-029 @testing:T8 the DVHs of two doses equal those worked out by hand from each dose, and a dose of another type is not compared', async () => {
    // Slices 1 and 2 of equal thickness: half the volume gets one value, half the other.
    const layered = (sop: string, low: number, high: number, extra = {}) => grid(sop, 0, { dose: ([, , z]: number[]) => (z < 1.5 ? low : high), ...extra });
    const load = async (second: ReturnType<typeof grid>) => {
      importDose.mockResolvedValueOnce({ ok: true, grid: layered('first', 2, 6) });
      await loadRtdose(ref('first'));
      importDose.mockResolvedValueOnce({ ok: true, grid: second });
      await loadSecondRtdose(ref('second'));
      await settle();
    };
    await load(layered('second', 1, 9));
    for (const [of, low, high] of [['dvh', 2, 6], ['comparedDvh', 1, 9]] as const) {
      const entry = useDoseStore.getState()[of].ptv;
      if (!isDvhResult(entry) || !entry.stats) throw new Error(`no ${of}`);
      expect([entry.stats.min, entry.stats.max, entry.stats.d98, entry.stats.d2]).toEqual([low, high, low, high]);
      expect(entry.stats.mean).toBeCloseTo((low + high) / 2, 5);
      const at = (gy: number) => entry.curveVolumeFraction[Math.round(gy / 0.01)];
      expect(at(low / 2)).toBeCloseTo(1, 5);
      expect(at((low + high) / 2)).toBeCloseTo(0.5, 5);
    }
    await load(layered('second', 1, 9, { doseType: 'EFFECTIVE' }));
    expect(useDoseStore.getState().comparedDvh).toEqual({});
    expect(comparisonRefusal(useDoseStore.getState())).toContain('different types (PHYSICAL and EFFECTIVE)');
  });

  it('@links:SRS-079 @testing:T4 an edit marks both as recomputing and replaces both; a structure hidden and edited has no old result', async () => {
    await loadBoth();
    await settle();
    const volume = (of: 'dvh' | 'comparedDvh') => { const entry = useDoseStore.getState()[of].ptv; return isDvhResult(entry) ? entry.insideVolumeCc : null; };
    const before = volume('dvh');
    expect(volume('comparedDvh')).toBe(before);
    setPtv({ contours: [1, 2].map((z) => square(z, 4)) });
    expect([mean('dvh'), mean('comparedDvh')]).toEqual(['recomputing', 'recomputing']);
    await settle();
    expect(volume('dvh')).toBeGreaterThan(before ?? 0);
    expect(volume('comparedDvh')).toBe(volume('dvh'));
    setPtv({ isVisible: false });
    setPtv({ contours: [square(1, 2)] });
    expect([mean('dvh'), mean('comparedDvh')]).toEqual([undefined, undefined]);
    setPtv({ isVisible: true });
    await settle();
    expect([mean('dvh'), mean('comparedDvh')]).toEqual([2, 3]);
  });

  it('@links:SRS-079 @testing:T5 doses that are not alike, a sum and a removed second dose have no compared DVH', async () => {
    await loadBoth();
    await settle();
    const pending = chooseView('sum');
    combineWorker.answer();
    await pending;
    await settle();
    expect(mean('dvh')).toBe(5);
    expect(useDoseStore.getState().comparedDvh).toEqual({});
    await chooseView('first');
    await settle();
    expect(mean('comparedDvh')).toBe(3);
    removeSecondDose();
    await settle();
    expect(useDoseStore.getState().comparedDvh).toEqual({});
    expect(mean('dvh')).toBe(2);
    importDose.mockResolvedValueOnce({ ok: true, grid: grid('beam', 1, { summationType: 'BEAM' }) });
    await loadSecondRtdose(ref('beam'));
    await settle();
    expect(useDoseStore.getState().comparedDvh).toEqual({});
    expect(comparisonRefusal(useDoseStore.getState())).toContain('cover different things');
  });

  it('@links:SRS-079 @testing:T6 a structure outside one dose only is incomplete for that dose only', async () => {
    importDose.mockResolvedValueOnce({ ok: true, grid: grid('first', 2) });
    await loadRtdose(ref('first'));
    importDose.mockResolvedValueOnce({ ok: true, grid: makeTestGrid({ dimensions: [6, 8, 4], origin: [2, 0, 0], dose: () => 3, sopInstanceUID: 'second', description: 'second' }) });
    await loadSecondRtdose(ref('second'));
    await settle();
    const complete = (['dvh', 'comparedDvh'] as const).map((of) => { const entry = useDoseStore.getState()[of].ptv; return isDvhResult(entry) && entry.complete; });
    expect(complete).toEqual([true, false]);
  });

  it('@links:SRS-079 @testing:T9 a goal on a hidden structure has a result for both doses, also one added while they are compared', async () => {
    setPtv({ isVisible: false });
    await loadBoth();
    await settle();
    expect([mean('dvh'), mean('comparedDvh')]).toEqual([undefined, undefined]);
    useDoseStore.getState().addGoal({ id: 'g', structureName: 'ptv', kind: 'mean', comparison: 'at-most', limit: { value: 2.5, unit: 'Gy' } });
    await settle();
    expect([mean('dvh'), mean('comparedDvh')]).toEqual([2, 3]);
    await chooseView('second');
    await settle();
    expect([mean('dvh'), mean('comparedDvh')]).toEqual([3, 2]);
  });

  it('@links:SYS-029 @testing:T9 each goal has the value and verdict worked out by hand from each dose', async () => {
    // Slices 1 and 2 of equal thickness: half the volume gets one value, half the other.
    const layered = (sop: string, low: number, high: number) => grid(sop, 0, { dose: ([, , z]: number[]) => (z < 1.5 ? low : high) });
    importDose.mockResolvedValueOnce({ ok: true, grid: layered('first', 2, 6) });
    await loadRtdose(ref('first'));
    importDose.mockResolvedValueOnce({ ok: true, grid: layered('second', 1, 9) });
    await loadSecondRtdose(ref('second'));
    await settle();
    const limit = (value: number, unit: 'Gy' | 'percent') => ({ value, unit });
    const goals: [ClinicalGoal, [number, string], [number, string]][] = [
      [{ id: 'mean', structureName: 'PTV', kind: 'mean', comparison: 'at-most', limit: limit(4.5, 'Gy') }, [4, 'pass'], [5, 'fail']],
      [{ id: 'd95', structureName: 'PTV', kind: 'dose-at-volume', volume: { value: 95, unit: 'percent' }, comparison: 'at-least', limit: limit(2, 'Gy') }, [2, 'pass'], [1, 'fail']],
      [{ id: 'max', structureName: 'PTV', kind: 'max', comparison: 'at-least', limit: limit(7, 'Gy') }, [6, 'fail'], [9, 'pass']],
      [{ id: 'v2', structureName: 'PTV', kind: 'volume-at-dose', dose: limit(2, 'Gy'), comparison: 'at-least', limit: limit(75, 'percent') }, [100, 'pass'], [50, 'fail']],
    ];
    const { dvh, comparedDvh } = useDoseStore.getState();
    for (const [goal, first, second] of goals) {
      const got = [dvh, comparedDvh].map((entries) => { const { achieved, status } = evaluateGoal(goal, activeStructures(), entries, null); return [achieved?.value, status]; });
      expect(got, goal.id).toEqual([first, second]);
    }
  });
});
