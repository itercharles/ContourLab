import { describe, expect, it } from 'vitest';
import { combineDoses, combinationRefusal, doubleCountingWarning } from './doseCombine';
import { createDoseSampler, sampleDose } from './doseSampling';
import { makeTestGrid, voxelPosition } from './testDoseGrid';

const f = ([x, y, z]: [number, number, number]) => 1 + 0.1 * x + 0.2 * y + 0.3 * z;
const g = ([x]: [number, number, number]) => 2 + 0.05 * x;

const first = () => makeTestGrid({ dimensions: [7, 7, 7], dose: f, sopInstanceUID: 'first', description: 'Plan' });
// Finer than the first (0.5 mm), starting 1 mm in, so it covers voxels 1..5 of the first.
const finer = (extra = {}) =>
  makeTestGrid({
    dimensions: [9, 9, 9], origin: [1, 1, 1], pixelSpacing: [0.5, 0.5], frameOffsets: Array.from({ length: 9 }, (_, k) => k * 0.5),
    dose: g, sopInstanceUID: 'second', description: 'Boost', ...extra,
  });

function expectedAt(grid: ReturnType<typeof makeTestGrid>, i: number, j: number, k: number, op: 'sum' | 'difference') {
  const p = voxelPosition(grid, i, j, k);
  return op === 'sum' ? f(p) + g(p) : g(p) - f(p);
}

describe('combineDoses', () => {
  it('@links:SYS-029 @testing:T1 @links:SRS-068 @testing:T1 sum and difference lie on the first lattice and match the analytic values, with a finer second dose', () => {
    const a = first();
    const b = finer();
    for (const op of ['sum', 'difference'] as const) {
      const result = combineDoses(a, b, op);
      if (!result.ok) throw new Error(result.reason);
      const grid = result.grid;
      expect(grid.dimensions).toEqual([5, 5, 5]);
      expect(grid.pixelSpacing).toEqual(a.pixelSpacing);
      expect(grid.frameOffsets).toEqual([0, 1, 2, 3, 4]);
      expect(grid.origin).toEqual([1, 1, 1]);
      const tolerance = 0.005 * Math.max(a.maxDoseGy + b.maxDoseGy, 1);
      for (let k = 0; k < 5; k += 1) {
        for (let j = 0; j < 5; j += 1) {
          for (let i = 0; i < 5; i += 1) {
            const stored = grid.doseGy[k * 25 + j * 5 + i];
            expect(Math.abs(stored - expectedAt(a, i + 1, j + 1, k + 1, op))).toBeLessThan(tolerance);
          }
        }
      }
      const sampler = createDoseSampler(grid);
      const probe: [number, number, number] = [2.5, 3.5, 2.5];
      expect(Math.abs((sampleDose(sampler, probe) ?? NaN) - (op === 'sum' ? f(probe) + g(probe) : g(probe) - f(probe)))).toBeLessThan(tolerance);
      expect(grid.minDoseGy).toBeLessThanOrEqual(grid.maxDoseGy);
    }
  });

  it('@links:SRS-068 @testing:T1 a second dose with reversed frame order and decreasing offsets gives the same values', () => {
    const a = first();
    const reversed = makeTestGrid({
      dimensions: [9, 9, 9], origin: [1, 1, 5], pixelSpacing: [0.5, 0.5], frameOffsets: Array.from({ length: 9 }, (_, k) => -k * 0.5),
      dose: g, sopInstanceUID: 'second', description: 'Boost',
    });
    const result = combineDoses(a, reversed, 'sum');
    if (!result.ok) throw new Error(result.reason);
    expect(result.grid.dimensions).toEqual([5, 5, 5]);
    const probe: [number, number, number] = [3, 3, 3];
    const value = sampleDose(createDoseSampler(result.grid), probe) ?? NaN;
    expect(Math.abs(value - (f(probe) + g(probe)))).toBeLessThan(0.05);
  });

  it('@links:SRS-068 @testing:T2 the combined dose is the box the second dose covers and holds nothing outside it', () => {
    const result = combineDoses(first(), finer(), 'sum');
    if (!result.ok) throw new Error(result.reason);
    const sampler = createDoseSampler(result.grid);
    expect(sampleDose(sampler, [0, 0, 0])).toBeNull();
    expect(sampleDose(sampler, [6, 6, 6])).toBeNull();
    expect(sampleDose(sampler, [3, 3, 3])).not.toBeNull();
  });

  it('@links:SRS-068 @testing:T2 two doses with no voxel in common are refused', () => {
    const far = finer();
    far.origin = [100, 100, 100];
    const result = combineDoses(first(), far, 'sum');
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? '' : result.reason).toMatch(/no voxel in common/);
  });

  it('@links:SRS-068 @testing:T2 a second grid rotated so the covered voxels are not a box is refused', () => {
    const c = Math.SQRT1_2;
    const rotated = makeTestGrid({
      dimensions: [9, 9, 9], origin: [3, 0, 0], rowDirection: [c, c, 0], columnDirection: [-c, c, 0], dose: g, sopInstanceUID: 'second',
    });
    const result = combineDoses(first(), rotated, 'sum');
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? '' : result.reason).toMatch(/rotated/);
  });

  it('@links:SRS-068 @testing:T3 a sum of two beam doses is named a sum, names no plan and keeps the first frame of reference', () => {
    const a = makeTestGrid({ dimensions: [7, 7, 7], dose: f, sopInstanceUID: 'b1', summationType: 'BEAM', description: 'Beam 1', referencedPlanSopInstanceUID: 'plan' });
    const b = finer({ sopInstanceUID: 'b2', summationType: 'BEAM', description: 'Beam 2', referencedPlanSopInstanceUID: 'plan' });
    const result = combineDoses(a, b, 'sum');
    if (!result.ok) throw new Error(result.reason);
    expect(result.grid.description).toBe('Sum of Beam 1 and Beam 2');
    expect(result.grid.summationType).toBe('BEAM');
    expect(result.grid.derived).toEqual({ operation: 'sum', firstLabel: 'Beam 1', secondLabel: 'Beam 2' });
    expect(result.grid.referencedPlanSopInstanceUID).toBeNull();
    expect(result.grid.frameOfReferenceUID).toBe(a.frameOfReferenceUID);
    expect(result.grid.sopInstanceUID).toBe('derived:sum:b1:b2');
  });

  it('@links:SYS-029 @testing:T4 the same dose, other types and unstated or different summation types are refused with their reasons', () => {
    const a = first();
    expect(combinationRefusal(a, a)).toMatch(/different dose/);
    expect(combinationRefusal(a, finer({ doseType: 'EFFECTIVE' }))).toMatch(/different types/);
    expect(combinationRefusal(a, finer({ summationType: '' }))).toMatch(/does not state/);
    expect(combinationRefusal(a, finer({ summationType: 'BEAM' }))).toMatch(/cover different things/);
    expect(combinationRefusal(a, finer({ frameOfReferenceUID: 'other' }))).toMatch(/frames of reference/);
    expect(combinationRefusal(a, finer())).toBeNull();
    expect(combineDoses(a, finer({ summationType: 'BEAM' }), 'sum')).toMatchObject({ ok: false });
  });

  it('@links:SYS-029 @testing:T7 doses naming the same plan carry the double-counting warning; different plans or none do not', () => {
    const named = (plan: string | null) => makeTestGrid({ referencedPlanSopInstanceUID: plan });
    expect(doubleCountingWarning(named('p'), named('p'))).toMatch(/twice/);
    expect(doubleCountingWarning(named('p'), named('q'))).toBeNull();
    expect(doubleCountingWarning(named(null), named(null))).toBeNull();
  });
});
