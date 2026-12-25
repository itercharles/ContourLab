import { describe, expect, it } from 'vitest';
import type { ClinicalGoal, Structure } from '@contourlab/shared-types';
import { linearDvh } from '../../components/dose/doseTestState';
import { goalMarkers } from './dvhGoalMarkers';

const structures: Structure[] = [{ id: 'ptv', name: 'PTV', type: 'PTV', color: [255, 0, 0], contours: [], isVisible: true }];
const dvh = { ptv: linearDvh('ptv', 60, 20) };
const base = { id: 'g', structureName: 'ptv', comparison: 'at-most' as const };
const place = (goal: Omit<ClinicalGoal, 'id' | 'structureName' | 'comparison'>, reference: number | null = null) =>
  goalMarkers([{ ...base, ...goal }], structures, ['ptv'], dvh, reference).map((m) => [m.doseGy, m.volumeFraction]);

describe('goals as points of the DVH plot @links:SRS-062 @testing:T8', () => {
  it('converts volumes in cm3 and doses in percent', () => {
    expect(place({ kind: 'dose-at-volume', volume: { value: 95, unit: 'percent' }, limit: { value: 50, unit: 'Gy' } })).toEqual([[50, 0.95]]);
    expect(place({ kind: 'dose-at-volume', volume: { value: 2, unit: 'cc' }, limit: { value: 90, unit: 'percent' } }, 50)).toEqual([[45, 0.1]]);
    expect(place({ kind: 'volume-at-dose', dose: { value: 20, unit: 'Gy' }, limit: { value: 5, unit: 'cc' } })).toEqual([[20, 0.25]]);
    expect(place({ kind: 'max', limit: { value: 54, unit: 'Gy' } })).toEqual([[54, 0]]);
    expect(place({ kind: 'min', limit: { value: 40, unit: 'Gy' } })).toEqual([[40, 1]]);
  });

  it('leaves out what has no point: a mean, a percentage without a reference, a volume larger than the structure', () => {
    expect(place({ kind: 'mean', limit: { value: 20, unit: 'Gy' } })).toEqual([]);
    expect(place({ kind: 'max', limit: { value: 107, unit: 'percent' } })).toEqual([]);
    expect(place({ kind: 'dose-at-volume', volume: { value: 30, unit: 'cc' }, limit: { value: 20, unit: 'Gy' } })).toEqual([]);
  });
});
