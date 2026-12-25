import type { ClinicalGoal, GoalEvaluation, Structure } from '@contourlab/shared-types';
import type { DvhEntry } from '../store/doseStore';
import { isDvhResult } from '../store/doseStore';
import { evaluateGoal, goalLabel, matchStructure } from './clinicalGoals';

/** A clinical goal as a point of the DVH plot: the curve has to pass on the right side of it. */
export interface DvhGoalMarker {
  goalId: string;
  structureId: string;
  label: string;
  comparison: ClinicalGoal['comparison'];
  status: GoalEvaluation['status'];
  doseGy: number;
  /** Share of the structure's volume, 0 to 1. */
  volumeFraction: number;
}

/**
 * Where a goal lies on the plot, or null when it has no single point there: a mean dose, a percentage
 * without a reference dose, or a volume the structure does not have.
 */
function pointOf(goal: ClinicalGoal, volumeCc: number, referenceDoseGy: number | null): { doseGy: number; volumeFraction: number } | null {
  const toGy = (value: number, unit: string) =>
    unit === 'percent' ? (referenceDoseGy === null ? null : (value / 100) * referenceDoseGy) : value;
  const toFraction = (value: number, unit: string) => (unit === 'cc' ? value / volumeCc : value / 100);
  let doseGy: number | null = null;
  let volumeFraction = 0;
  if (goal.kind === 'dose-at-volume' && goal.volume) {
    doseGy = toGy(goal.limit.value, goal.limit.unit);
    volumeFraction = toFraction(goal.volume.value, goal.volume.unit);
  } else if (goal.kind === 'volume-at-dose' && goal.dose) {
    doseGy = toGy(goal.dose.value, goal.dose.unit);
    volumeFraction = toFraction(goal.limit.value, goal.limit.unit);
  } else if (goal.kind === 'max' || goal.kind === 'min') {
    doseGy = toGy(goal.limit.value, goal.limit.unit);
    volumeFraction = goal.kind === 'max' ? 0 : 1;
  }
  return doseGy === null || volumeFraction > 1 ? null : { doseGy, volumeFraction };
}

/** Markers of the goals on the plotted structures, with the verdict the goal list gives (SRS-063). */
export function goalMarkers(
  goals: ClinicalGoal[],
  structures: Structure[],
  plottedIds: string[],
  dvh: Record<string, DvhEntry>,
  referenceDoseGy: number | null
): DvhGoalMarker[] {
  return goals.flatMap((goal) => {
    const match = matchStructure(goal.structureName, structures);
    if ('reason' in match || !plottedIds.includes(match.structure.id)) return [];
    const entry = dvh[match.structure.id];
    if (!isDvhResult(entry) || entry.insideVolumeCc <= 0) return [];
    const point = pointOf(goal, entry.insideVolumeCc, referenceDoseGy);
    if (!point) return [];
    const { status } = evaluateGoal(goal, structures, dvh, referenceDoseGy);
    return [{ goalId: goal.id, structureId: match.structure.id, label: goalLabel(goal), comparison: goal.comparison, status, ...point }];
  });
}
