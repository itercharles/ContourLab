import { describe, expect, it } from 'vitest';
import type { ContourSlice, Volume } from '@contourlab/shared-types';
import { rasterizeContoursToMask } from '../contouring/sliceMask';
import { computeDvh, volumeAtLeast, type DvhVolume } from './dvh';
import { makeTestGrid } from './testDoseGrid';

type Vec3 = [number, number, number];

function square(z: number, x0: number, y0: number, x1: number, y1: number): ContourSlice {
  return {
    slicePosition: z,
    isClosed: true,
    points: new Float32Array([x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z]),
  } as ContourSlice;
}

function volume(dimensions: [number, number, number], spacing: Vec3, origin: Vec3 = [0, 0, 0]): DvhVolume {
  return { dimensions, spacing, origin, directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1] } as DvhVolume;
}

describe('computeDvh', () => {
  it('weighs each voxel by its slab thickness with uneven slices; Dx and Vd follow their definitions @links:SRS-061 @testing:T1', () => {
    // One voxel per slice at z = 0, 1, 3 mm; slabs 1, 1.5 and 2 mm; dose = z.
    const grid = makeTestGrid({ dimensions: [4, 4, 4], dose: ([, , z]) => z });
    const contours = [0, 1, 3].map((z) => square(z, -0.4, -0.4, 0.4, 0.4));
    const result = computeDvh(grid, { structureId: 's', revision: 1, contours, volume: volume([4, 4, 3], [1, 1, 1.5]), slicePositions: [0, 1, 3] });
    expect(result.insideVolumeCc).toBeCloseTo(4.5 / 1000, 9);
    expect(result.stats?.max).toBeCloseTo(3, 6);
    expect(result.stats?.min).toBeCloseTo(0, 6);
    expect(result.stats?.mean).toBeCloseTo((3 * 2 + 1 * 1.5) / 4.5, 6);
    // Hottest 50% = 2.25 mm³: 3 Gy covers 2 mm³, so the lowest dose in it is 1 Gy.
    expect(result.stats?.d50).toBeCloseTo(1, 6);
    expect(result.stats?.d2).toBeCloseTo(3, 6);
    expect(result.stats?.d98).toBeCloseTo(0, 6);
    expect(volumeAtLeast(result, 1)).toBeCloseTo(3.5 / 1000, 9);
    expect(volumeAtLeast(result, 3.01)).toBe(0);
  });

  it('reports a uniform dose without binning error @links:SRS-061 @testing:T2', () => {
    const grid = makeTestGrid({ dimensions: [10, 10, 5], dose: () => 1.234 });
    const result = computeDvh(grid, { structureId: 's', revision: 1, contours: [1, 2, 3].map((z) => square(z, 2, 2, 6, 6)), volume: volume([10, 10, 5], [1, 1, 1]), slicePositions: [0, 1, 2, 3, 4] });
    for (const value of Object.values(result.stats ?? {})) expect(value).toBeCloseTo(1.234, 5);
  });

  it('leaves voxels outside the grid out of the statistics instead of counting them as zero @links:SRS-061 @testing:T3', () => {
    const grid = makeTestGrid({ dimensions: [5, 10, 4], dose: () => 2 });
    // The structure spans x 0..9; the grid ends at x = 4.
    const contours = [1, 2].map((z) => square(z, -0.4, 1.6, 9.4, 5.4));
    const result = computeDvh(grid, { structureId: 's', revision: 1, contours, volume: volume([12, 10, 4], [1, 1, 1]), slicePositions: [0, 1, 2, 3] });
    expect(result.complete).toBe(false);
    expect(result.outsideFraction).toBeCloseTo(0.5, 6);
    expect(result.stats?.min).toBeCloseTo(2, 6);
    expect(result.stats?.mean).toBeCloseTo(2, 6);
  });

  describe('agrees with an independent computation from the analytic dose', () => {
    const analytic = ([x, y, z]: Vec3) => 1 + 0.3 * x + 0.2 * y + 0.5 * z;
    const grid = makeTestGrid({ dimensions: [30, 30, 12], pixelSpacing: [1, 1], dose: analytic });
    const vol = volume([30, 30, 12], [1, 1, 1]);
    const slicePositions = Array.from({ length: 12 }, (_, k) => k);
    const contours = [2, 3, 4, 5, 6, 7].map((z) => square(z, 4.3, 5.2, 18.7, 21.4));
    const result = computeDvh(grid, { structureId: 's', revision: 1, contours, volume: vol, slicePositions });

    // Independent: analytic dose at the centre of every voxel in the structure's mask, 1 mm³ each.
    const doses: number[] = [];
    for (const contour of contours) {
      const mask = rasterizeContoursToMask([contour], vol as Volume);
      mask.forEach((inside, index) => { if (inside) doses.push(analytic([index % 30, Math.floor(index / 30), contour.slicePosition])); });
    }
    doses.sort((a, b) => b - a);
    const total = doses.length;
    const dx = (p: number) => doses[Math.ceil((p / 100) * total) - 1];
    const max = doses[0];

    it('dose statistics within 1% of the maximum dose and curve volumes within 1% of the volume @links:SYS-025 @testing:T1', () => {
      const stats = result.stats;
      if (!stats) throw new Error('no stats');
      expect(result.insideVolumeCc).toBeCloseTo(total / 1000, 9);
      const expected = { min: doses[total - 1], max, mean: doses.reduce((a, b) => a + b, 0) / total, d98: dx(98), d95: dx(95), d50: dx(50), d2: dx(2) };
      for (const [key, value] of Object.entries(expected)) {
        expect(Math.abs(stats[key as keyof typeof stats] - value), key).toBeLessThanOrEqual(0.01 * max);
      }
      result.curveDoseGy.forEach((dose, i) => {
        const independent = doses.filter((d) => d >= dose - 1e-6).length / total;
        expect(Math.abs(result.curveVolumeFraction[i] - independent)).toBeLessThanOrEqual(0.01);
      });
    });

    it('volume receiving at least an entered dose within 1% of the volume @links:SYS-025 @testing:T2', () => {
      for (const d of [5, 8.5, 12]) {
        const independent = doses.filter((value) => value >= d).length / 1000;
        expect(Math.abs(volumeAtLeast(result, d) - independent)).toBeLessThanOrEqual(0.01 * (total / 1000));
      }
    });
  });
});
