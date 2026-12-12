import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { ClinicalGoal, DoseGrid, DvhResult } from '@contourlab/shared-types';

export type DvhEntry = DvhResult | { status: 'recomputing' } | { status: 'error'; message: string };

export const DEFAULT_ISODOSE_LEVELS = [95, 80, 50, 30];
export const DEFAULT_OPACITY = 0.5;
export const DEFAULT_THRESHOLD_FRACTION = 0.1;

interface DoseState {
  grid: DoseGrid | null;
  loading: boolean;
  loadError: string | null;
  referenceDoseGy: number | null;
  opacity: number;
  thresholdFraction: number;
  isodoseLevels: number[];          // percent of the reference dose, or of the maximum when none
  selectedStructureIds: string[];
  dvh: Record<string, DvhEntry>;
  revisions: Record<string, number>;
  vdQueryGy: number | null;
  fourthViewMode: '3d' | 'dvh';
  volumeUnit: 'percent' | 'cc';
  /** Clinical goals of the review; kept across doses and image sets until the user changes them (SRS-064). */
  goals: ClinicalGoal[];
  setLoading: (loading: boolean) => void;
  setGrid: (grid: DoseGrid) => void;
  setLoadError: (message: string | null) => void;
  clear: () => void;
  setReferenceDoseGy: (gy: number | null) => void;
  setOpacity: (opacity: number) => void;
  setThresholdFraction: (fraction: number) => void;
  setIsodoseLevels: (levels: number[]) => void;
  toggleStructure: (structureId: string) => void;
  bumpRevision: (structureId: string) => number;
  setDvhEntry: (structureId: string, entry: DvhEntry) => void;
  setVdQueryGy: (gy: number | null) => void;
  setFourthViewMode: (mode: '3d' | 'dvh') => void;
  setVolumeUnit: (unit: 'percent' | 'cc') => void;
  addGoal: (goal: ClinicalGoal) => void;
  updateGoal: (goal: ClinicalGoal) => void;
  removeGoal: (goalId: string) => void;
  replaceGoals: (goals: ClinicalGoal[]) => void;
}

const settingsDefaults = {
  referenceDoseGy: null,
  opacity: DEFAULT_OPACITY,
  thresholdFraction: DEFAULT_THRESHOLD_FRACTION,
  isodoseLevels: DEFAULT_ISODOSE_LEVELS,
};

export const useDoseStore = create<DoseState>()(
  immer((set, get) => ({
    grid: null,
    loading: false,
    loadError: null,
    ...settingsDefaults,
    selectedStructureIds: [],
    dvh: {},
    revisions: {},
    vdQueryGy: null,
    fourthViewMode: '3d',
    volumeUnit: 'percent',
    goals: [],
    setLoading: (loading) => set((s) => { s.loading = loading; }),
    // A newly loaded dose starts from the default settings (SRS-060 T6) and replaces the previous one.
    setGrid: (grid) =>
      set((s) => {
        s.grid = grid as never;
        s.loading = false;
        s.loadError = null;
        Object.assign(s, settingsDefaults, { isodoseLevels: [...DEFAULT_ISODOSE_LEVELS] });
        s.dvh = {};
      }),
    setLoadError: (message) => set((s) => { s.loadError = message; s.loading = false; }),
    clear: () =>
      set((s) => {
        s.grid = null;
        s.loading = false;
        s.loadError = null;
        s.dvh = {};
        s.fourthViewMode = '3d';
        Object.assign(s, settingsDefaults, { isodoseLevels: [...DEFAULT_ISODOSE_LEVELS] });
      }),
    setReferenceDoseGy: (gy) => set((s) => { s.referenceDoseGy = gy !== null && gy > 0 ? gy : null; }),
    setOpacity: (opacity) => set((s) => { s.opacity = Math.min(1, Math.max(0, opacity)); }),
    setThresholdFraction: (fraction) => set((s) => { s.thresholdFraction = Math.min(1, Math.max(0, fraction)); }),
    setIsodoseLevels: (levels) =>
      set((s) => {
        s.isodoseLevels = [...new Set(levels.filter((l) => Number.isFinite(l) && l > 0))].sort((a, b) => b - a);
      }),
    toggleStructure: (structureId) =>
      set((s) => {
        s.selectedStructureIds = s.selectedStructureIds.includes(structureId)
          ? s.selectedStructureIds.filter((id) => id !== structureId)
          : [...s.selectedStructureIds, structureId];
      }),
    bumpRevision: (structureId) => {
      const next = (get().revisions[structureId] ?? 0) + 1;
      set((s) => { s.revisions[structureId] = next; });
      return next;
    },
    setDvhEntry: (structureId, entry) => set((s) => { s.dvh[structureId] = entry as never; }),
    setVdQueryGy: (gy) => set((s) => { s.vdQueryGy = gy !== null && gy >= 0 ? gy : null; }),
    setFourthViewMode: (mode) => set((s) => { s.fourthViewMode = mode; }),
    setVolumeUnit: (unit) => set((s) => { s.volumeUnit = unit; }),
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

/** A dose value as shown: Gy to 0.01 without a reference dose, percent to 0.1 with one (SYS-024 T4, T5). */
export function formatDose(gy: number, referenceDoseGy: number | null): string {
  if (referenceDoseGy === null) return `${gy.toFixed(2)} Gy`;
  return `${((gy / referenceDoseGy) * 100).toFixed(1)}% (${gy.toFixed(2)} Gy)`;
}
