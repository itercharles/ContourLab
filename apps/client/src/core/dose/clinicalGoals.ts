import type { ClinicalGoal, GoalEvaluation, Structure } from '@contourlab/shared-types';
import type { DvhEntry } from '../store/doseStore';
import { doseAtVolume, volumeAtLeast } from './dvh';

type Unit = ClinicalGoal['limit']['unit'];

// The step each unit is shown at in the panel; the verdict is decided on the value as shown (SRS-063).
const STEP: Record<Unit, number> = { Gy: 0.01, percent: 0.1, cc: 0.01 };
const DECIMALS: Record<Unit, number> = { Gy: 2, percent: 1, cc: 2 };

export function normaliseName(name: string): string {
  return name.trim().toLowerCase();
}

/** Exact name match ignoring case and surrounding spaces; no alias or fuzzy match (RCM-023). */
export function matchStructure(structureName: string, structures: Structure[]): { structure: Structure } | { reason: string } {
  const wanted = normaliseName(structureName);
  const matches = structures.filter((s) => normaliseName(s.name) === wanted);
  if (matches.length === 1) return { structure: matches[0] };
  const name = structureName.trim();
  return { reason: matches.length === 0 ? `No structure named "${name}"` : `${matches.length} structures named "${name}"` };
}

export function isDoseGoal(goal: ClinicalGoal): boolean {
  return goal.kind !== 'volume-at-dose';
}

function needsReference(goal: ClinicalGoal): boolean {
  return (isDoseGoal(goal) && goal.limit.unit === 'percent') || goal.dose?.unit === 'percent';
}

const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/**
 * The one validation rule for a goal, used by the goal form and the protocol reader (SWDD-024).
 * Returns the reason a goal is invalid, or null.
 */
export function validateGoal(goal: unknown): string | null {
  if (!goal || typeof goal !== 'object') return 'Not a goal';
  const g = goal as Partial<ClinicalGoal>;
  if (typeof g.id !== 'string') return 'Goal has no id';
  if (typeof g.structureName !== 'string' || g.structureName.trim() === '') return 'Enter a structure name';
  if (!['dose-at-volume', 'mean', 'max', 'min', 'volume-at-dose'].includes(g.kind as string)) return 'Unknown goal type';
  if (g.comparison !== 'at-least' && g.comparison !== 'at-most') return 'Choose at least or at most';
  if (g.kind === 'dose-at-volume') {
    if (!g.volume || (g.volume.unit !== 'percent' && g.volume.unit !== 'cc') || !positive(g.volume.value)) return 'Enter a volume above 0';
    if (g.volume.unit === 'percent' && g.volume.value > 100) return 'A volume in percent is at most 100';
  } else if (g.volume !== undefined) return 'Only a dose-at-volume goal has a volume';
  if (g.kind === 'volume-at-dose') {
    if (!g.dose || (g.dose.unit !== 'Gy' && g.dose.unit !== 'percent') || !positive(g.dose.value)) return 'Enter a dose above 0';
  } else if (g.dose !== undefined) return 'Only a volume goal has a dose';
  const limit = g.limit;
  if (!limit || typeof limit.value !== 'number' || !Number.isFinite(limit.value) || limit.value < 0) return 'Enter a limit of 0 or more';
  const units: Unit[] = g.kind === 'volume-at-dose' ? ['percent', 'cc'] : ['Gy', 'percent'];
  if (!units.includes(limit.unit)) return 'The limit unit does not fit the goal type';
  if (g.kind === 'volume-at-dose' && limit.unit === 'percent' && limit.value > 100) return 'A volume in percent is at most 100';
  return null;
}

function trim(value: number): string {
  return String(Number(value.toFixed(4)));
}

export function goalLabel(goal: ClinicalGoal): string {
  let metric: string;
  switch (goal.kind) {
    case 'dose-at-volume':
      metric = `D${trim(goal.volume?.value ?? 0)}${goal.volume?.unit === 'cc' ? 'cc' : '%'}`;
      break;
    case 'volume-at-dose':
      metric = `V${trim(goal.dose?.value ?? 0)}${goal.dose?.unit === 'percent' ? '%' : 'Gy'}`;
      break;
    default:
      metric = { mean: 'Dmean', max: 'Dmax', min: 'Dmin' }[goal.kind];
  }
  return `${metric} ${goal.comparison === 'at-least' ? '≥' : '≤'} ${formatLimit(goal.limit.value, goal.limit.unit)}`;
}

function formatLimit(value: number, unit: Unit): string {
  return unit === 'Gy' ? `${trim(value)} Gy` : unit === 'cc' ? `${trim(value)} cm³` : `${trim(value)}%`;
}

export function formatAchieved(achieved: NonNullable<GoalEvaluation['achieved']>): string {
  const text = achieved.value.toFixed(DECIMALS[achieved.unit]);
  return achieved.unit === 'Gy' ? `${text} Gy` : achieved.unit === 'cc' ? `${text} cm³` : `${text}%`;
}

function roundToShown(value: number, unit: Unit): number {
  return Math.round(value / STEP[unit]) / Math.round(1 / STEP[unit]);
}

/**
 * Evaluates a goal from its structure's DVH result (SRS-063, SWDD-024). It never passes when the
 * structure is missing or ambiguous, the reference dose it needs is not set, the DVH is being
 * computed, failed or is incomplete, or a Dxcc exceeds the structure.
 */
export function evaluateGoal(
  goal: ClinicalGoal,
  structures: Structure[],
  dvh: Record<string, DvhEntry>,
  referenceDoseGy: number | null
): GoalEvaluation {
  const match = matchStructure(goal.structureName, structures);
  if ('reason' in match) return { status: 'not-evaluated', reason: match.reason };
  if (needsReference(goal) && referenceDoseGy === null) {
    return { status: 'not-evaluated', reason: 'Set a reference dose' };
  }
  const entry = dvh[match.structure.id];
  if (!entry || ('status' in entry && entry.status === 'recomputing')) return { status: 'evaluating' };
  if ('status' in entry) return { status: 'not-evaluated', reason: entry.message };
  if (!entry.stats) return { status: 'not-evaluated', reason: 'No part of the structure is inside the dose grid' };
  if (!entry.complete) {
    return { status: 'not-evaluated', reason: `Incomplete: ${(entry.outsideFraction * 100).toFixed(1)}% of the structure is outside the dose grid` };
  }

  const reference = referenceDoseGy ?? 0;
  let raw: number;
  if (goal.kind === 'volume-at-dose') {
    const dose = goal.dose ?? { value: 0, unit: 'Gy' as const };
    const doseGy = dose.unit === 'percent' ? (dose.value / 100) * reference : dose.value;
    const cc = volumeAtLeast(entry, doseGy);
    raw = goal.limit.unit === 'cc' ? cc : (cc / entry.insideVolumeCc) * 100;
  } else {
    let doseGy: number;
    if (goal.kind === 'dose-at-volume') {
      const volume = goal.volume ?? { value: 0, unit: 'percent' as const };
      const cc = volume.unit === 'cc' ? volume.value : (volume.value / 100) * entry.insideVolumeCc;
      if (volume.unit === 'cc' && cc > entry.insideVolumeCc) {
        return {
          status: 'not-evaluated',
          reason: `D${trim(volume.value)}cc exceeds the structure volume (${entry.insideVolumeCc.toFixed(2)} cm³)`,
        };
      }
      doseGy = doseAtVolume(entry, cc);
    } else {
      doseGy = entry.stats[goal.kind];
    }
    raw = goal.limit.unit === 'percent' ? (doseGy / reference) * 100 : doseGy;
  }

  const value = roundToShown(raw, goal.limit.unit);
  const pass = goal.comparison === 'at-least' ? value >= goal.limit.value : value <= goal.limit.value;
  return { status: pass ? 'pass' : 'fail', achieved: { value, unit: goal.limit.unit } };
}
