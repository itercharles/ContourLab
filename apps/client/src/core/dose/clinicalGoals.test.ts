import { describe, expect, it } from 'vitest';
import type { ClinicalGoal, ContourSlice, DvhResult, Structure, Volume } from '@contourlab/shared-types';
import { rasterizeContoursToMask } from '../contouring/sliceMask';
import type { DvhEntry } from '../store/doseStore';
import { evaluateGoal, goalLabel, matchStructure, validateGoal } from './clinicalGoals';
import { computeDvh, doseAtVolume, type DvhVolume } from './dvh';
import { makeTestGrid } from './testDoseGrid';

type Vec3 = [number, number, number];

function structure(id: string, name: string): Structure {
  return { id, name, type: 'OAR', color: [0, 0, 0], contours: [], isVisible: true } as Structure;
}

function goal(partial: Partial<ClinicalGoal>): ClinicalGoal {
  return { id: 'g', structureName: 'PTV', kind: 'max', comparison: 'at-most', limit: { value: 10, unit: 'Gy' }, ...partial };
}

/** Five 1 cm³ samples at 5, 4, 3, 2 and 1 Gy (hand-computed example). */
function steps(id = 'ptv', complete = true): DvhResult {
  return {
    structureId: id,
    revision: 1,
    insideVolumeCc: 5,
    outsideFraction: complete ? 0 : 0.2,
    complete,
    stats: { min: 1, max: 5, mean: 3, d98: 1, d95: 1, d50: 3, d2: 5 },
    curveDoseGy: [],
    curveVolumeFraction: [],
    sortedDoseGy: Float64Array.of(5, 4, 3, 2, 1),
    cumulativeVolumeCc: Float64Array.of(1, 2, 3, 4, 5),
  };
}

const ptv = [structure('ptv', 'PTV')];
const dvh = (entry: DvhEntry = steps()): Record<string, DvhEntry> => ({ ptv: entry });

describe('clinical goals', () => {
  it('Dxcc and Vd in percent follow their definitions, and Dx% equals the statistic @links:SRS-063 @testing:T1', () => {
    const at = (g: Partial<ClinicalGoal>, ref: number | null = null) => evaluateGoal(goal(g), ptv, dvh(), ref).achieved?.value;
    // Hottest 2.5 cm³ reach into the 3 Gy sample.
    expect(at({ kind: 'dose-at-volume', volume: { value: 2.5, unit: 'cc' }, comparison: 'at-least', limit: { value: 0, unit: 'Gy' } })).toBe(3);
    expect(at({ kind: 'dose-at-volume', volume: { value: 2, unit: 'cc' }, comparison: 'at-least', limit: { value: 0, unit: 'Gy' } })).toBe(4);
    // 3 Gy is 60% of a 5 Gy reference; three of five cm³ receive at least 3 Gy.
    expect(at({ kind: 'volume-at-dose', dose: { value: 60, unit: 'percent' }, limit: { value: 100, unit: 'percent' } }, 5)).toBe(60);
    expect(at({ kind: 'volume-at-dose', dose: { value: 3.5, unit: 'Gy' }, limit: { value: 5, unit: 'cc' } })).toBe(2);
    expect(at({ kind: 'mean', limit: { value: 0, unit: 'Gy' } })).toBe(3);
    expect(at({ kind: 'min', limit: { value: 0, unit: 'Gy' } })).toBe(1);

    const grid = makeTestGrid({ dimensions: [20, 20, 8], dose: ([x, y, z]) => 1 + 0.2 * x + 0.1 * y + 0.3 * z });
    const contours = [2, 3, 4, 5].map((z) => ({ slicePosition: z, isClosed: true, points: new Float32Array([3.3, 4.2, z, 15.7, 4.2, z, 15.7, 16.4, z, 3.3, 16.4, z]) }) as ContourSlice);
    const result = computeDvh(grid, { structureId: 'ptv', revision: 1, contours, volume: { dimensions: [20, 20, 8], spacing: [1, 1, 1], origin: [0, 0, 0], directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1] } as DvhVolume, slicePositions: [0, 1, 2, 3, 4, 5, 6, 7] });
    for (const [percent, stat] of [[95, result.stats?.d95], [50, result.stats?.d50], [2, result.stats?.d2], [98, result.stats?.d98]] as const) {
      expect(doseAtVolume(result, (percent / 100) * result.insideVolumeCc)).toBe(stat);
    }
  });

  it('decides the verdict on the value as shown, equality passing @links:SRS-063 @testing:T2', () => {
    const verdict = (g: Partial<ClinicalGoal>, entry: DvhResult, ref: number | null = null) => evaluateGoal(goal(g), ptv, dvh(entry), ref).status;
    const withMax = (max: number): DvhResult => ({ ...steps(), stats: { ...steps().stats!, max } });
    // Gy: 45.004 shows as 45.00.
    expect(verdict({ kind: 'max', comparison: 'at-most', limit: { value: 45, unit: 'Gy' } }, withMax(45.004))).toBe('pass');
    expect(verdict({ kind: 'max', comparison: 'at-most', limit: { value: 45, unit: 'Gy' } }, withMax(45.01))).toBe('fail');
    expect(verdict({ kind: 'max', comparison: 'at-least', limit: { value: 45, unit: 'Gy' } }, withMax(44.996))).toBe('pass');
    expect(verdict({ kind: 'max', comparison: 'at-least', limit: { value: 45, unit: 'Gy' } }, withMax(44.99))).toBe('fail');
    // Percent of a 60 Gy reference: 57.0 Gy is 95.0%; 56.94 Gy is 94.9%.
    expect(verdict({ kind: 'max', comparison: 'at-least', limit: { value: 95, unit: 'percent' } }, withMax(57), 60)).toBe('pass');
    expect(verdict({ kind: 'max', comparison: 'at-least', limit: { value: 95, unit: 'percent' } }, withMax(56.94), 60)).toBe('fail');
    expect(verdict({ kind: 'max', comparison: 'at-most', limit: { value: 95, unit: 'percent' } }, withMax(57.06), 60)).toBe('fail');
    // cc: V3.5Gy = 2 cm³.
    expect(verdict({ kind: 'volume-at-dose', dose: { value: 3.5, unit: 'Gy' }, comparison: 'at-most', limit: { value: 2, unit: 'cc' } }, steps())).toBe('pass');
    expect(verdict({ kind: 'volume-at-dose', dose: { value: 3.5, unit: 'Gy' }, comparison: 'at-most', limit: { value: 1.99, unit: 'cc' } }, steps())).toBe('fail');
    expect(verdict({ kind: 'volume-at-dose', dose: { value: 3.5, unit: 'Gy' }, comparison: 'at-least', limit: { value: 2.01, unit: 'cc' } }, steps())).toBe('fail');
  });

  it('matches a structure name ignoring only case and surrounding spaces @links:SRS-063 @testing:T3', () => {
    const structures = [structure('a', ' Spinal Cord '), structure('b', 'PTV_60')];
    expect(matchStructure('spinal cord', structures)).toEqual({ structure: structures[0] });
    expect(matchStructure('  SPINAL CORD', structures)).toEqual({ structure: structures[0] });
    expect('reason' in matchStructure('SpinalCord', structures)).toBe(true);
    expect('reason' in matchStructure('PTV', structures)).toBe(true);
    expect('reason' in matchStructure('PTV 60', structures)).toBe(true);
  });

  it('does not evaluate a Dxcc goal larger than the structure @links:SRS-063 @testing:T4', () => {
    const over = evaluateGoal(goal({ kind: 'dose-at-volume', volume: { value: 5.5, unit: 'cc' }, comparison: 'at-least', limit: { value: 0, unit: 'Gy' } }), ptv, dvh(), null);
    expect(over.status).toBe('not-evaluated');
    expect(over.reason).toContain('exceeds the structure volume');
    const equal = evaluateGoal(goal({ kind: 'dose-at-volume', volume: { value: 5, unit: 'cc' }, comparison: 'at-least', limit: { value: 1, unit: 'Gy' } }), ptv, dvh(), null);
    expect(equal).toEqual({ status: 'pass', achieved: { value: 1, unit: 'Gy' } });
  });

  it('never passes a goal whose evaluation is not sound, and says why @links:SYS-026 @testing:T2', () => {
    const passing = goal({ kind: 'max', comparison: 'at-least', limit: { value: 0, unit: 'Gy' } });
    expect(evaluateGoal(passing, [structure('x', 'Cord')], dvh(), null)).toEqual({ status: 'not-evaluated', reason: 'No structure named "PTV"' });
    expect(evaluateGoal(passing, [structure('ptv', 'PTV'), structure('p2', 'ptv ')], dvh(), null)).toEqual({ status: 'not-evaluated', reason: '2 structures named "PTV"' });
    const incomplete = evaluateGoal(passing, ptv, dvh(steps('ptv', false)), null);
    expect(incomplete.status).toBe('not-evaluated');
    expect(incomplete.reason).toContain('20.0% of the structure is outside the dose grid');
    const percent = evaluateGoal(goal({ kind: 'max', comparison: 'at-least', limit: { value: 0, unit: 'percent' } }), ptv, dvh(), null);
    expect(percent).toEqual({ status: 'not-evaluated', reason: 'Set a reference dose' });
    const vPercent = evaluateGoal(goal({ kind: 'volume-at-dose', dose: { value: 50, unit: 'percent' }, comparison: 'at-least', limit: { value: 0, unit: 'cc' } }), ptv, dvh(), null);
    expect(vPercent.status).toBe('not-evaluated');
    expect(evaluateGoal(passing, ptv, {}, null).status).toBe('evaluating');
    expect(evaluateGoal(passing, ptv, dvh({ status: 'recomputing' }), null).status).toBe('evaluating');
    expect(evaluateGoal(passing, ptv, dvh({ status: 'error', message: 'Worker failed' }), null)).toEqual({ status: 'not-evaluated', reason: 'Worker failed' });
    expect(evaluateGoal(passing, ptv, dvh({ ...steps(), stats: null }), null).status).toBe('not-evaluated');
  });

  describe('agrees with values computed independently from an analytic dose', () => {
    const analytic = ([x, y, z]: Vec3) => 2 + 0.25 * x + 0.15 * y + 0.4 * z;
    const grid = makeTestGrid({ dimensions: [30, 30, 12], dose: analytic });
    const vol = { dimensions: [30, 30, 12], spacing: [1, 1, 1], origin: [0, 0, 0], directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1] } as DvhVolume;
    const contours = [2, 3, 4, 5, 6, 7].map((z) => ({ slicePosition: z, isClosed: true, points: new Float32Array([4.3, 5.2, z, 18.7, 5.2, z, 18.7, 21.4, z, 4.3, 21.4, z]) }) as ContourSlice);
    const result = computeDvh(grid, { structureId: 'ptv', revision: 1, contours, volume: vol, slicePositions: Array.from({ length: 12 }, (_, k) => k) });

    // Independent: analytic dose at every masked voxel centre, 1 mm³ each.
    const doses: number[] = [];
    for (const contour of contours) {
      const mask = rasterizeContoursToMask([contour], vol as Volume);
      mask.forEach((inside, index) => { if (inside) doses.push(analytic([index % 30, Math.floor(index / 30), contour.slicePosition])); });
    }
    doses.sort((a, b) => b - a);
    const totalCc = doses.length / 1000;
    const maxDose = doses[0];
    const dAtCc = (cc: number) => doses[Math.min(doses.length, Math.ceil(cc * 1000 - 1e-9)) - 1];
    const vAt = (gy: number) => doses.filter((d) => d >= gy).length / 1000;
    const reference = 8;

    const cases: Array<[string, Partial<ClinicalGoal>, number]> = [
      ['D95%', { kind: 'dose-at-volume', volume: { value: 95, unit: 'percent' }, limit: { value: 0, unit: 'Gy' } }, dAtCc(0.95 * totalCc)],
      ['D0.1cc', { kind: 'dose-at-volume', volume: { value: 0.1, unit: 'cc' }, limit: { value: 0, unit: 'Gy' } }, dAtCc(0.1)],
      ['Dmean', { kind: 'mean', limit: { value: 0, unit: 'Gy' } }, doses.reduce((a, b) => a + b, 0) / doses.length],
      ['Dmax', { kind: 'max', limit: { value: 0, unit: 'Gy' } }, maxDose],
      ['Dmin %', { kind: 'min', limit: { value: 0, unit: 'percent' } }, (doses[doses.length - 1] / reference) * 100],
      ['V7Gy cc', { kind: 'volume-at-dose', dose: { value: 7, unit: 'Gy' }, limit: { value: 0, unit: 'cc' } }, vAt(7)],
      ['V90% %', { kind: 'volume-at-dose', dose: { value: 90, unit: 'percent' }, limit: { value: 0, unit: 'percent' } }, (vAt(0.9 * reference) / totalCc) * 100],
    ];

    it.each(cases)('@links:SYS-026 @testing:T1 %s within 1%% and with the verdict its value implies', (_name, partial, expected) => {
      const atLeast = evaluateGoal(goal({ comparison: 'at-least', ...partial }), ptv, { ptv: result }, reference);
      const scale = partial.kind === 'volume-at-dose' ? (partial.limit?.unit === 'cc' ? totalCc : 100) : partial.limit?.unit === 'percent' ? (maxDose / reference) * 100 : maxDose;
      expect(Math.abs((atLeast.achieved?.value ?? NaN) - expected)).toBeLessThanOrEqual(0.01 * scale);
      const value = atLeast.achieved!.value;
      const unit = partial.limit!.unit;
      expect(evaluateGoal(goal({ ...partial, comparison: 'at-least', limit: { value, unit } }), ptv, { ptv: result }, reference).status).toBe('pass');
      expect(evaluateGoal(goal({ ...partial, comparison: 'at-most', limit: { value: value - 1, unit } }), ptv, { ptv: result }, reference).status).toBe('fail');
    });
  });

  it('validates goals with one rule, units fitting the goal type', () => {
    expect(validateGoal(goal({ limit: { value: 0, unit: 'Gy' } }))).toBeNull();
    expect(validateGoal(goal({ kind: 'mean', limit: { value: 5, unit: 'cc' } }))).toContain('unit');
    expect(validateGoal(goal({ kind: 'volume-at-dose', dose: { value: 20, unit: 'Gy' }, limit: { value: 30, unit: 'Gy' } }))).toContain('unit');
    expect(validateGoal(goal({ kind: 'max', volume: { value: 5, unit: 'cc' } }))).toContain('volume');
    expect(validateGoal(goal({ kind: 'dose-at-volume', volume: { value: 120, unit: 'percent' } }))).toContain('100');
    expect(validateGoal(goal({ kind: 'dose-at-volume' }))).toContain('volume');
    expect(validateGoal(goal({ structureName: '  ' }))).toContain('structure');
    expect(validateGoal(goal({ limit: { value: -1, unit: 'Gy' } }))).toContain('limit');
    expect(validateGoal(goal({ limit: { value: Number.NaN, unit: 'Gy' } }))).toContain('limit');
  });

  it('labels goals the way clinicians write them', () => {
    expect(goalLabel(goal({ kind: 'dose-at-volume', volume: { value: 95, unit: 'percent' }, comparison: 'at-least', limit: { value: 95, unit: 'percent' } }))).toBe('D95% ≥ 95%');
    expect(goalLabel(goal({ kind: 'dose-at-volume', volume: { value: 0.03, unit: 'cc' }, limit: { value: 45, unit: 'Gy' } }))).toBe('D0.03cc ≤ 45 Gy');
    expect(goalLabel(goal({ kind: 'volume-at-dose', dose: { value: 20, unit: 'Gy' }, limit: { value: 30, unit: 'percent' } }))).toBe('V20Gy ≤ 30%');
    expect(goalLabel(goal({ kind: 'mean', limit: { value: 26, unit: 'Gy' } }))).toBe('Dmean ≤ 26 Gy');
  });
});
