import { describe, expect, it } from 'vitest';
import type { ContourSlice, Volume } from '@contourlab/shared-types';
import { rasterizeContoursToMask } from '../contouring/sliceMask';
import { computeDvh, doseAtVolume, volumeAtLeast, type DvhVolume } from './dvh';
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

  it('keeps one value per voxel and equals a sort of every voxel with its volume, with many slab thicknesses @links:SRS-061 @testing:T6', () => {
    const slicePositions = [0, 1, 2, 3.5, 5, 7, 9, 12];
    const grid = makeTestGrid({ dimensions: [20, 20, 14], dose: ([x, y, z]) => 20 + 3 * Math.sin(x * 1.3) + 2 * Math.cos(y * 0.7) + 0.4 * z });
    const contours = slicePositions.map((z) => square(z, 2.6, 3.6, 15.4, 14.4));
    const result = computeDvh(grid, { structureId: 's', revision: 1, contours, volume: volume([20, 20, 8], [1, 1, 1]), slicePositions });

    const slabs = [1, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
    const voxels = slicePositions.flatMap((z, slice) =>
      Array.from({ length: 13 * 11 }, (_, n) => {
        const i = 3 + (n % 13);
        const j = 4 + Math.floor(n / 13);
        // Slices between two dose frames get the mean of both.
        const at = (k: number) => grid.doseGy[k * 400 + j * 20 + i];
        return { dose: (at(Math.floor(z)) + at(Math.ceil(z))) / 2, cc: slabs[slice] / 1000 };
      })
    ).sort((a, b) => b.dose - a.dose);
    const total = voxels.reduce((sum, voxel) => sum + voxel.cc, 0);
    const volumeFrom = (gy: number) => voxels.reduce((sum, voxel) => sum + (voxel.dose >= gy ? voxel.cc : 0), 0);
    const hottest = (cc: number) => {
      let sum = 0;
      return voxels.find((voxel) => (sum += voxel.cc) >= cc)?.dose ?? NaN;
    };

    expect(result.samples.reduce((sum, group) => sum + group.sortedDoseGy.length, 0)).toBe(voxels.length);
    expect(result.insideVolumeCc).toBeCloseTo(total, 9);
    expect(result.stats?.mean).toBeCloseTo(voxels.reduce((sum, voxel) => sum + voxel.dose * voxel.cc, 0) / total, 9);
    expect(result.stats?.min).toBeCloseTo(voxels[voxels.length - 1].dose, 9);
    for (const cc of [0.0005, 0.0333, 0.4441, 1.0007, total * 0.9503]) expect(doseAtVolume(result, cc)).toBeCloseTo(hottest(cc), 9);
    expect(doseAtVolume(result, total * 2)).toBe(result.stats?.min);
    for (const gy of [0, 18.003, 21.507, 24.111, 40]) expect(volumeAtLeast(result, gy)).toBeCloseTo(volumeFrom(gy), 9);
    result.curveDoseGy.forEach((gy, step) => {
      if (step % 50 === 7) expect(result.curveVolumeFraction[step]).toBeCloseTo(volumeFrom(gy) / total, 9);
    });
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
