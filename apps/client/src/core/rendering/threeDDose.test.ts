import { describe, expect, it } from 'vitest';
import { createDoseSampler, sampleDose } from '../dose/doseSampling';
import { makeTestGrid, type TestGridOptions } from '../dose/testDoseGrid';
import { isodoseSurface } from './threeDDose';

type Vec3 = [number, number, number];

/** A dose that falls by 1 Gy per mm from 60 Gy at a centre. */
const CENTRE: Vec3 = [-12, 7, 31];
const cone = (p: Vec3) => Math.max(0, 60 - Math.hypot(p[0] - CENTRE[0], p[1] - CENTRE[1], p[2] - CENTRE[2]));

const grids: [string, TestGridOptions][] = [
  ['head first', { origin: [-42, -23, 1], dimensions: [25, 41, 31], pixelSpacing: [1.5, 2.5], frameOffsets: Array.from({ length: 31 }, (_, k) => 2 * k) }],
  ['reversed directions with decreasing offsets', { origin: [18, 37, 1], rowDirection: [-1, 0, 0], columnDirection: [0, -1, 0], dimensions: [25, 41, 31], pixelSpacing: [1.5, 2.5], frameOffsets: Array.from({ length: 31 }, (_, k) => 2 * k) }],
  ['feet first with decreasing offsets', { origin: [18, -23, 1], rowDirection: [-1, 0, 0], columnDirection: [0, 1, 0], dimensions: [25, 41, 31], pixelSpacing: [1.5, 2.5], frameOffsets: Array.from({ length: 31 }, (_, k) => -2 * k) }],
  ['uneven frames', { origin: [-42, -23, 1], dimensions: [25, 41, 25], pixelSpacing: [1.5, 2.5], frameOffsets: Array.from({ length: 25 }, (_, k) => (k < 12 ? 2 * k : 22 + 3 * (k - 11))) }],
];

describe('isodose surface in patient coordinates @links:SRS-028 @testing:T10', () => {
  it.each(grids)('lies where the dose is the level, facing out of the dose: %s', (_, options) => {
    const grid = makeTestGrid({ ...options, dose: cone });
    const surface = isodoseSurface(grid, 42);
    if (!surface) throw new Error('no surface');
    const sampler = createDoseSampler(grid);
    expect(surface.points.length).toBeGreaterThan(300);
    for (let p = 0; p < surface.points.length; p += 3) {
      const at: Vec3 = [surface.points[p], surface.points[p + 1], surface.points[p + 2]];
      expect(Math.abs((sampleDose(sampler, at) ?? 0) - 42)).toBeLessThan(0.01);
      const out = at.map((v, a) => v - CENTRE[a]);
      // 18 mm from the centre, to within what the voxels resolve.
      expect(Math.abs(Math.hypot(...out) - 18)).toBeLessThan(0.3);
      const facing = (out[0] * surface.normals[p] + out[1] * surface.normals[p + 1] + out[2] * surface.normals[p + 2]) / Math.hypot(...out);
      expect(facing).toBeGreaterThan(0.95);
    }
  });

  it('is left open where the level reaches the edge of the grid', () => {
    const grid = makeTestGrid({ dimensions: [6, 6, 6], dose: ([x]) => 10 * x });
    const surface = isodoseSurface(grid, 25);
    if (!surface) throw new Error('no surface');
    // Only the plane x = 2.5: no lid on the sides of the grid.
    for (let p = 0; p < surface.points.length; p += 3) expect(surface.points[p]).toBeCloseTo(2.5, 4);
  });

  it('is absent for a level the dose does not reach, and for no level', () => {
    const grid = makeTestGrid({ dose: () => 20 });
    expect(isodoseSurface(grid, 21)).toBeNull();
    expect(isodoseSurface(grid, 0)).toBeNull();
    expect(isodoseSurface(grid, 10)).toBeNull();
  });
});
