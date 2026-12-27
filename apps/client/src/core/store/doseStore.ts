import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { ClinicalGoal, DoseGrid, DvhResult, RtPlanSummary } from '@contourlab/shared-types';

export type DvhEntry = DvhResult | { status: 'recomputing' } | { status: 'error'; message: string };

export type FourthViewMode = '3d' | 'dvh' | 'bev';

/** The plan of the loaded dose (SYS-027): being read, shown, or absent with the reason. */
export type PlanState = { status: 'loading' } | { status: 'none'; reason: string } | { status: 'loaded'; plan: RtPlanSummary };

/** Where a reference dose taken from the plan came from; null when the user typed it (SYS-027 T3). */
export interface ReferenceSource {
  planLabel: string;
  targetDescription: string;
}

/** Which dose the views draw: a loaded dose, or the sum or difference of the two (SYS-029). */
export type DoseView = 'first' | 'second' | 'sum' | 'difference';

/** State of making the sum or difference: never leaves the dose shown different from the one drawn. */
export type CombinationState = { status: 'idle' } | { status: 'combining'; view: 'sum' | 'difference' } | { status: 'failed'; reason: string };

export const DEFAULT_ISODOSE_LEVELS = [95, 80, 50, 30];
export const DEFAULT_OPACITY = 0.5;
export const DEFAULT_THRESHOLD_FRACTION = 0.1;

interface DoseState {
  /** The dose shown: the first, the second, or a derived grid; everything reads this (SWDD-027). */
  grid: DoseGrid | null;
  first: DoseGrid | null;
  firstStudyUID: string | null;
  second: DoseGrid | null;
  secondStudyUID: string | null;
  secondLoading: boolean;
  secondError: string | null;
  /** What `grid` is, so the panel names the dose drawn and not the choice made. */
  view: DoseView;
  combination: CombinationState;
  loading: boolean;
  loadError: string | null;
  referenceDoseGy: number | null;
  referenceSource: ReferenceSource | null;
  plan: PlanState | null;
  /** True when the plan was loaded from the repository on its own, not read for a dose (SRS-071). */
  planAlone: boolean;
  /** Whether the plan's beams are drawn on the planar views (SYS-028 T5); shown for each new dose. */
  showBeams: boolean;
  opacity: number;
  thresholdFraction: number;
  isodoseLevels: number[];          // percent of the reference dose, or of the maximum when none
  dvh: Record<string, DvhEntry>;
  /** The DVHs of the other loaded dose while two doses are compared (SRS-079). */
  comparedDvh: Record<string, DvhEntry>;
  revisions: Record<string, number>;
  vdQueryGy: number | null;
  /** The dose under the pointer in the DVH plot and the structure highlighted there or in the statistics table. */
  dvhCursor: { gy: number | null; structureId: string | null };
  fourthViewMode: FourthViewMode;
  /** The beam and step shown in the beam's eye view; it holds only for the plan it names. */
  beamView: { planUID: string; beam: number; step: number } | null;
  volumeUnit: 'percent' | 'cc';
  /** Dose axis and dose values of the DVH view; percent needs a reference dose and falls back to Gy without one. */
  dvhDoseUnit: 'percent' | 'Gy';
  /** Clinical goals of the review; kept across doses and image sets until the user changes them (SRS-064). */
  goals: ClinicalGoal[];
  setLoading: (loading: boolean) => void;
  setGrid: (grid: DoseGrid, studyInstanceUID?: string) => void;
  setSecondLoading: (loading: boolean) => void;
  setSecondError: (message: string | null) => void;
  /** Holds a second dose; what was drawn returns to the first dose. */
  setSecond: (grid: DoseGrid, studyInstanceUID: string) => void;
  removeSecond: () => void;
  /** Draws another dose: keeps display settings and goals, clears the reference dose and the DVHs (SRS-069 T3). */
  showDose: (view: DoseView, grid: DoseGrid) => void;
  setCombination: (state: CombinationState) => void;
  setLoadError: (message: string | null) => void;
  clear: () => void;
  setReferenceDoseGy: (gy: number | null, source?: ReferenceSource | null) => void;
  setPlan: (plan: PlanState) => void;
  /** Holds a plan loaded on its own; it stays when a dose that names it is loaded (SRS-071). */
  setPlanAlone: (plan: PlanState) => void;
  unloadPlan: () => void;
  setShowBeams: (show: boolean) => void;
  setOpacity: (opacity: number) => void;
  setThresholdFraction: (fraction: number) => void;
  setIsodoseLevels: (levels: number[]) => void;
  bumpRevision: (structureId: string) => number;
  setDvhEntry: (structureId: string, entry: DvhEntry, of?: 'dvh' | 'comparedDvh') => void;
  dropDvhEntry: (structureId: string, of?: 'dvh' | 'comparedDvh') => void;
  setVdQueryGy: (gy: number | null) => void;
  setDvhCursor: (gy: number | null, structureId: string | null) => void;
  setFourthViewMode: (mode: FourthViewMode) => void;
  setBeamView: (view: { planUID: string; beam: number; step: number }) => void;
  setVolumeUnit: (unit: 'percent' | 'cc') => void;
  setDvhDoseUnit: (unit: 'percent' | 'Gy') => void;
  addGoal: (goal: ClinicalGoal) => void;
  updateGoal: (goal: ClinicalGoal) => void;
  removeGoal: (goalId: string) => void;
  replaceGoals: (goals: ClinicalGoal[]) => void;
}

// The plan and a reference taken from it go with the dose: reset whenever the dose is replaced or cleared.
const settingsDefaults = {
  referenceDoseGy: null,
  referenceSource: null,
  plan: null,
  planAlone: false,
  showBeams: true,
  opacity: DEFAULT_OPACITY,
  thresholdFraction: DEFAULT_THRESHOLD_FRACTION,
  isodoseLevels: DEFAULT_ISODOSE_LEVELS,
};

/** A plan loaded on its own stays for a dose that names it, or for a combination of doses (SRS-071 T3). */
function keepsPlanAlone(s: DoseState, grid: DoseGrid | null): boolean {
  if (!s.planAlone || s.plan?.status !== 'loaded') return false;
  return grid === null || Boolean(grid.derived) || s.plan.plan.sopInstanceUID === grid.referencedPlanSopInstanceUID;
}

const COMBINED_PLAN_REASON = 'The shown dose combines two doses, so it has no single plan.';

/**
 * Makes `grid` the dose drawn. Opacity, threshold, isodose levels and goals
 * stay; the reference dose and its source are cleared so one set for another dose is never applied
 * (RCM-026); the DVHs belong to the old grid and go. A loaded dose waits for its plan; a sum or
 * difference has none.
 */
function applyShown(s: DoseState, view: DoseView, grid: DoseGrid): void {
  s.grid = grid as never;
  s.view = view;
  s.referenceDoseGy = null;
  s.referenceSource = null;
  if (!keepsPlanAlone(s, grid)) {
    s.plan = (view === 'sum' || view === 'difference' ? { status: 'none', reason: COMBINED_PLAN_REASON } : null) as never;
    s.planAlone = false;
  }
  s.dvh = {};
  s.comparedDvh = {};
}

export const useDoseStore = create<DoseState>()(
  immer((set, get) => ({
    grid: null,
    first: null,
    firstStudyUID: null,
    second: null,
    secondStudyUID: null,
    secondLoading: false,
    secondError: null,
    view: 'first',
    combination: { status: 'idle' },
    loading: false,
    loadError: null,
    ...settingsDefaults,
    dvh: {},
    comparedDvh: {},
    revisions: {},
    vdQueryGy: null,
    dvhCursor: { gy: null, structureId: null },
    fourthViewMode: '3d',
    beamView: null,
    volumeUnit: 'percent',
    dvhDoseUnit: 'percent',
    goals: [],
    setLoading: (loading) => set((s) => { s.loading = loading; }),
    // A newly loaded dose starts from the default settings (SRS-060 T6) and replaces the previous one.
    setGrid: (grid, studyInstanceUID = '') =>
      set((s) => {
        s.grid = grid as never;
        s.first = grid as never;
        s.firstStudyUID = studyInstanceUID;
        s.second = null;
        s.secondStudyUID = null;
        s.secondLoading = false;
        s.secondError = null;
        s.view = 'first';
        s.combination = { status: 'idle' };
        s.loading = false;
        s.loadError = null;
        const keep = keepsPlanAlone(s, grid);
        const plan = s.plan;
        Object.assign(s, settingsDefaults, { isodoseLevels: [...DEFAULT_ISODOSE_LEVELS] });
        if (keep) { s.plan = plan as never; s.planAlone = true; }
        s.dvh = {};
        s.comparedDvh = {};
      }),
    setLoadError: (message) => set((s) => { s.loadError = message; s.loading = false; }),
    setSecondLoading: (loading) => set((s) => { s.secondLoading = loading; if (loading) s.secondError = null; }),
    setSecondError: (message) => set((s) => { s.secondError = message; s.secondLoading = false; }),
    setSecond: (grid, studyInstanceUID) =>
      set((s) => {
        s.second = grid as never;
        s.comparedDvh = {};
        s.secondStudyUID = studyInstanceUID;
        s.secondLoading = false;
        s.secondError = null;
        if (s.view !== 'first' && s.first) applyShown(s, 'first', s.first);
        s.combination = { status: 'idle' };
      }),
    removeSecond: () =>
      set((s) => {
        s.second = null;
        s.comparedDvh = {};
        s.secondStudyUID = null;
        s.secondError = null;
        if (s.view !== 'first' && s.first) applyShown(s, 'first', s.first);
        s.combination = { status: 'idle' };
      }),
    showDose: (view, grid) =>
      set((s) => {
        applyShown(s, view, grid);
        s.combination = { status: 'idle' };
      }),
    setCombination: (state) => set((s) => { s.combination = state; }),
    clear: () =>
      set((s) => {
        s.grid = null;
        s.first = null;
        s.firstStudyUID = null;
        s.second = null;
        s.secondStudyUID = null;
        s.secondLoading = false;
        s.secondError = null;
        s.view = 'first';
        s.combination = { status: 'idle' };
        s.loading = false;
        s.loadError = null;
        s.dvh = {};
        s.comparedDvh = {};
        const keep = keepsPlanAlone(s, null);
        const plan = s.plan;
        Object.assign(s, settingsDefaults, { isodoseLevels: [...DEFAULT_ISODOSE_LEVELS] });
        if (keep) { s.plan = plan as never; s.planAlone = true; }
      }),
    setReferenceDoseGy: (gy, source = null) =>
      set((s) => {
        s.referenceDoseGy = gy !== null && gy > 0 ? gy : null;
        s.referenceSource = s.referenceDoseGy !== null && source ? source : null;
      }),
    setPlan: (plan) => set((s) => { s.plan = plan as never; s.planAlone = false; }),
    setPlanAlone: (plan) => set((s) => { s.plan = plan as never; s.planAlone = true; }),
    unloadPlan: () => set((s) => { s.plan = null; s.planAlone = false; }),
    setShowBeams: (show) => set((s) => { s.showBeams = show; }),
    setOpacity: (opacity) => set((s) => { s.opacity = Math.min(1, Math.max(0, opacity)); }),
    setThresholdFraction: (fraction) => set((s) => { s.thresholdFraction = Math.min(1, Math.max(0, fraction)); }),
    setIsodoseLevels: (levels) =>
      set((s) => {
        s.isodoseLevels = [...new Set(levels.filter((l) => Number.isFinite(l) && l > 0))].sort((a, b) => b - a);
      }),
    bumpRevision: (structureId) => {
      const next = (get().revisions[structureId] ?? 0) + 1;
      set((s) => { s.revisions[structureId] = next; });
      return next;
    },
    setDvhEntry: (structureId, entry, of = 'dvh') => set((s) => { s[of][structureId] = entry as never; }),
    dropDvhEntry: (structureId, of = 'dvh') => set((s) => { delete s[of][structureId]; }),
    setVdQueryGy: (gy) => set((s) => { s.vdQueryGy = gy !== null && gy >= 0 ? gy : null; }),
    setDvhCursor: (gy, structureId) => set((s) => { s.dvhCursor = { gy, structureId }; }),
    setBeamView: (beamView) => set((s) => { s.beamView = beamView; }),
    setFourthViewMode: (mode) => set((s) => { s.fourthViewMode = mode; }),
    setVolumeUnit: (unit) => set((s) => { s.volumeUnit = unit; }),
    setDvhDoseUnit: (unit) => set((s) => { s.dvhDoseUnit = unit; }),
    addGoal: (goal) => set((s) => { s.goals.push(goal); }),
    updateGoal: (goal) => set((s) => { s.goals = s.goals.map((g) => (g.id === goal.id ? goal : g)); }),
    removeGoal: (goalId) => set((s) => { s.goals = s.goals.filter((g) => g.id !== goalId); }),
    replaceGoals: (goals) => set((s) => { s.goals = goals; }),
  }))
);

export function isDvhResult(entry: DvhEntry | undefined): entry is DvhResult {
  return !!entry && 'structureId' in entry;
}

/** The dose a percentage refers to, and the words that name it, so the unit is always stated. */
export function percentBase(grid: DoseGrid, referenceDoseGy: number | null): { gy: number; label: string } {
  return referenceDoseGy !== null
    ? { gy: referenceDoseGy, label: `% of ${referenceDoseGy.toFixed(2)} Gy` }
    : { gy: grid.maxDoseGy, label: `% of max (${grid.maxDoseGy.toFixed(2)} Gy)` };
}

/** A difference of two doses as shown: always in Gy, never a percentage, signed unless it rounds to zero (SRS-069 T2, T5). */
export function formatDifference(gy: number): string {
  const size = Math.abs(gy).toFixed(2);
  if (size === '0.00') return '0.00 Gy';
  return `${gy < 0 ? '−' : '+'}${size} Gy`;
}

/** The largest absolute value of a difference grid, the scale of its colours and threshold. */
export function largestDifference(grid: DoseGrid): number {
  return Math.max(Math.abs(grid.minDoseGy), Math.abs(grid.maxDoseGy));
}

/** A dose value as shown: Gy to 0.01 without a reference dose, percent to 0.1 with one (SYS-024 T4, T5). */
export function formatDose(gy: number, referenceDoseGy: number | null): string {
  if (referenceDoseGy === null) return `${gy.toFixed(2)} Gy`;
  return `${((gy / referenceDoseGy) * 100).toFixed(1)}% (${gy.toFixed(2)} Gy)`;
}
