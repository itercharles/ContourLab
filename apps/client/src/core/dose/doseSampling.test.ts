import { describe, expect, it } from 'vitest';
import { createDoseSampler, gridEdgeSegments, isolineSegments, sampleDose, samplePlane } from './doseSampling';
import { makeTestGrid, voxelPosition } from './testDoseGrid';

type Vec3 = [number, number, number];

describe('sampleDose', () => {
  it('equals the stored value at grid points and the trilinear interpolation between them @links:SRS-060 @testing:T1', () => {
    const grid = makeTestGrid({ dimensions: [3, 3, 3], pixelSpacing: [2, 1], frameOffsets: [0, 3, 4], dose: ([x, y, z]) => x * y + z * z + 1 });
    const sampler = createDoseSampler(grid);
    for (const [i, j, k] of [[0, 0, 0], [2, 1, 1], [1, 2, 2]]) {
      const stored = grid.doseGy[k * 9 + j * 3 + i];
      expect(sampleDose(sampler, voxelPosition(grid, i, j, k))).toBeCloseTo(stored, 6);
    }
    // Point between voxels (0..1, 0..1, frames 0..1): fractions 0.25, 0.5, 1/3.
    const v = (i: number, j: number, k: number) => grid.doseGy[k * 9 + j * 3 + i];
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const layer = (k: number) => lerp(lerp(v(0, 0, k), v(1, 0, k), 0.25), lerp(v(0, 1, k), v(1, 1, k), 0.25), 0.5);
    expect(sampleDose(sampler, [0.25, 1, 1])).toBeCloseTo(lerp(layer(0), layer(1), 1 / 3), 6);
  });

  it('returns null outside the outermost voxel centres, never 0', () => {
    const sampler = createDoseSampler(makeTestGrid({ dimensions: [3, 3, 3], dose: () => 0 }));
    expect(sampleDose(sampler, [2, 2, 2])).toBe(0);
    expect(sampleDose(sampler, [2.1, 1, 1])).toBeNull();
    expect(sampleDose(sampler, [1, -0.1, 1])).toBeNull();
    expect(sampleDose(sampler, [1, 1, 2.1])).toBeNull();
  });

  it('places frames by uneven offsets', () => {
    const grid = makeTestGrid({ dimensions: [2, 2, 3], frameOffsets: [0, 1, 5], dose: ([, , z]) => z });
    expect(sampleDose(createDoseSampler(grid), [0, 0, 3])).toBeCloseTo(3, 6);
  });

  describe('places an analytic dose with a gradient along every grid axis @links:SYS-024 @testing:T3', () => {
    const centre: Vec3 = [12, -40, 75];
    // Linear dose, so trilinear interpolation reproduces it exactly: any error is a misplacement.
    const analytic = ([x, y, z]: Vec3) => 2 * (1 + (x - centre[0]) / 30 + (y - centre[1]) / 40 + (z - centre[2]) / 50);
    const n = 21;
    const spacing = 2;
    const half = ((n - 1) / 2) * spacing;
    // Off-centre on every axis by at least 3 mm, so a flip of any axis moves the sample.
    const samples: Vec3[] = [
      [5, 4, 3.5], [-6.3, 3.1, -4.4], [3.2, -7.7, 8.9], [-9.5, -3, 3.3], [7.25, 9.1, -6.6],
    ].map(([a, b, c]) => [centre[0] + a, centre[1] + b, centre[2] + c]);

    const cases: Array<{ name: string; row: Vec3; col: Vec3; decreasing?: boolean }> = [
      { name: 'head-first supine grid', row: [1, 0, 0], col: [0, 1, 0] },
      { name: 'feet-first supine grid', row: [-1, 0, 0], col: [0, 1, 0] },
      { name: 'grid with reversed direction cosines and decreasing offsets', row: [-1, 0, 0], col: [0, -1, 0], decreasing: true },
    ];

    function gridFor(row: Vec3, col: Vec3, decreasing = false) {
      const normal: Vec3 = [row[1] * col[2] - row[2] * col[1], row[2] * col[0] - row[0] * col[2], row[0] * col[1] - row[1] * col[0]];
      const offsets = Array.from({ length: n }, (_, k) => (decreasing ? -k : k) * spacing);
      const w0 = decreasing ? half : -half;
      const origin = [0, 1, 2].map((a) => centre[a] - row[a] * half - col[a] * half + normal[a] * w0) as Vec3;
      return makeTestGrid({ dimensions: [n, n, n], origin, rowDirection: row, columnDirection: col, pixelSpacing: [spacing, spacing], frameOffsets: offsets, dose: analytic });
    }

    for (const { name, row, col, decreasing } of cases) {
      it(name, () => {
        const sampler = createDoseSampler(gridFor(row, col, decreasing));
        for (const point of samples) {
          const shown = sampleDose(sampler, point);
          expect(shown).not.toBeNull();
          expect(Math.abs((shown as number) - analytic(point)) / analytic(point)).toBeLessThan(0.005);
        }
      });
    }

    it('fails the tolerance when the frames are read in the wrong order', () => {
      const grid = gridFor([1, 0, 0], [0, 1, 0]);
      const plane = n * n;
      const reversed = new Float32Array(grid.doseGy.length);
      for (let k = 0; k < n; k += 1) reversed.set(grid.doseGy.subarray(k * plane, (k + 1) * plane), (n - 1 - k) * plane);
      const sampler = createDoseSampler({ ...grid, doseGy: reversed });
      const errors = samples.map((p) => Math.abs((sampleDose(sampler, p) as number) - analytic(p)) / analytic(p));
      expect(Math.min(...errors)).toBeGreaterThan(0.005);
    });
  });
});

describe('samplePlane and isodose lines', () => {
  const grid = makeTestGrid({ dimensions: [21, 21, 3], dose: ([x]) => x });
  const sampler = createDoseSampler(grid);
  const toWorld = ([x, y]: [number, number]): Vec3 => [x / 2, y / 2, 1];

  it('draws isodose lines at the requested level within half a sample step @links:SRS-060 @testing:T2', () => {
    const plane = samplePlane(sampler, toWorld, 40, 40, 2);
    for (const level of [3.3, 7.5, 12.25]) {
      const segments = isolineSegments(plane, level);
      expect(segments.length).toBeGreaterThan(0);
      for (const [x1, , x2] of segments) {
        // Canvas x / 2 is patient x, and the dose equals patient x; half a step is 1 px = 0.5 mm.
        expect(Math.abs(x1 / 2 - level)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(x2 / 2 - level)).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('draws nothing beyond the grid @links:SRS-060 @testing:T4', () => {
    const plane = samplePlane(sampler, ([x, y]) => [x / 2 + 15, y / 2, 1], 40, 40, 2);
    expect(Number.isNaN(plane.values[plane.nx - 1])).toBe(true);
    for (const [x1, , x2] of isolineSegments(plane, 1)) {
      expect(x1 / 2 + 15).toBeLessThanOrEqual(20.5);
      expect(x2 / 2 + 15).toBeLessThanOrEqual(20.5);
    }
    const beyond = samplePlane(sampler, ([x, y]) => [x + 100, y, 1], 20, 20, 2);
    expect(isolineSegments(beyond, 1)).toHaveLength(0);
  });

  it('outlines the grid edge where the view extends beyond it @links:SRS-060 @testing:T7', () => {
    const across = samplePlane(sampler, ([x, y]) => [x / 2 + 15, y / 2, 1], 40, 40, 2);
    const edge = gridEdgeSegments(across);
    expect(edge.length).toBeGreaterThan(0);
    for (const [x1] of edge) expect(Math.abs(x1 / 2 + 15 - 20)).toBeLessThanOrEqual(1);
    const inside = samplePlane(sampler, ([x, y]) => [x / 4 + 5, y / 4 + 5, 1], 20, 20, 2);
    expect(gridEdgeSegments(inside)).toHaveLength(0);
  });
});
