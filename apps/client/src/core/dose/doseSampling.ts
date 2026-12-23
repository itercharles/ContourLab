import type { DoseGrid } from '@contourlab/shared-types';

type Vec3 = [number, number, number];

const EPS = 1e-6;

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Precomputed axes of a dose grid, so sampling many points does not redo the geometry. */
export interface DoseSampler {
  grid: DoseGrid;
  normal: Vec3;
  ascending: boolean;
}

export function createDoseSampler(grid: DoseGrid): DoseSampler {
  const offsets = grid.frameOffsets;
  return {
    grid,
    normal: cross(grid.rowDirection, grid.columnDirection),
    ascending: offsets[offsets.length - 1] >= offsets[0],
  };
}

/** Index k and fraction t with w between offsets[k] and offsets[k+1]; null outside the frames. */
function frameIndex(offsets: number[], ascending: boolean, w: number): [number, number] | null {
  const n = offsets.length;
  const first = offsets[0];
  const last = offsets[n - 1];
  const low = Math.min(first, last);
  const high = Math.max(first, last);
  if (w < low - EPS || w > high + EPS) return null;
  // Binary search on the offsets in the direction they run (they may decrease).
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    const beyond = ascending ? offsets[mid] <= w : offsets[mid] >= w;
    if (beyond) lo = mid;
    else hi = mid;
  }
  const span = offsets[hi] - offsets[lo];
  const t = span === 0 ? 0 : (w - offsets[lo]) / span;
  return [lo, Math.min(1, Math.max(0, t))];
}

/**
 * Dose in Gy at a patient position by trilinear interpolation, or null outside the grid, which
 * ends at its outermost voxel centres (SWDD-022). Never returns 0 for "outside".
 */
export function sampleDose(sampler: DoseSampler, point: Vec3): number | null {
  const { grid } = sampler;
  const [columns, rows] = grid.dimensions;
  const d: Vec3 = [point[0] - grid.origin[0], point[1] - grid.origin[1], point[2] - grid.origin[2]];
  const i = dot(d, grid.rowDirection) / grid.pixelSpacing[1];
  const j = dot(d, grid.columnDirection) / grid.pixelSpacing[0];
  if (i < -EPS || j < -EPS || i > columns - 1 + EPS || j > rows - 1 + EPS) return null;
  const frame = frameIndex(grid.frameOffsets, sampler.ascending, dot(d, sampler.normal));
  if (!frame) return null;

  const ci = Math.min(Math.max(i, 0), columns - 1);
  const cj = Math.min(Math.max(j, 0), rows - 1);
  const i0 = Math.min(Math.floor(ci), columns - 2 < 0 ? 0 : columns - 2);
  const j0 = Math.min(Math.floor(cj), rows - 2 < 0 ? 0 : rows - 2);
  const i1 = Math.min(i0 + 1, columns - 1);
  const j1 = Math.min(j0 + 1, rows - 1);
  const fi = ci - i0;
  const fj = cj - j0;
  const [k0, fk] = frame;
  const k1 = Math.min(k0 + 1, grid.frameOffsets.length - 1);
  const plane = columns * rows;
  const at = (ii: number, jj: number, kk: number) => grid.doseGy[kk * plane + jj * columns + ii];
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const layer = (kk: number) =>
    lerp(lerp(at(i0, j0, kk), at(i1, j0, kk), fi), lerp(at(i0, j1, kk), at(i1, j1, kk), fi), fj);
  return lerp(layer(k0), layer(k1), fk);
}

export interface DosePlane {
  values: Float32Array;   // NaN outside the grid
  nx: number;
  ny: number;
  step: number;           // canvas pixels between lattice points
}

/** Samples the dose on a lattice of canvas points every `step` pixels (SWDD-022). */
export function samplePlane(
  sampler: DoseSampler,
  canvasToWorld: (point: [number, number]) => Vec3,
  width: number,
  height: number,
  step = 2
): DosePlane {
  const nx = Math.max(2, Math.floor(width / step) + 1);
  const ny = Math.max(2, Math.floor(height / step) + 1);
  const values = new Float32Array(nx * ny);
  // canvasToWorld is affine for a planar view, so three corners give every lattice point.
  const o = canvasToWorld([0, 0]);
  const ex = canvasToWorld([step, 0]);
  const ey = canvasToWorld([0, step]);
  const dx: Vec3 = [ex[0] - o[0], ex[1] - o[1], ex[2] - o[2]];
  const dy: Vec3 = [ey[0] - o[0], ey[1] - o[1], ey[2] - o[2]];
  for (let y = 0; y < ny; y += 1) {
    for (let x = 0; x < nx; x += 1) {
      const p: Vec3 = [o[0] + dx[0] * x + dy[0] * y, o[1] + dx[1] * x + dy[1] * y, o[2] + dx[2] * x + dy[2] * y];
      const dose = sampleDose(sampler, p);
      values[y * nx + x] = dose === null ? Number.NaN : dose;
    }
  }
  return { values, nx, ny, step };
}

/**
 * Marching squares at `level` on a lattice; returns line segments in canvas pixels. Cells with an
 * undefined corner (NaN) produce no segment, so lines stop at the grid edge.
 */
export function isolineSegments(plane: DosePlane, level: number): Array<[number, number, number, number]> {
  const { values, nx, ny, step } = plane;
  const segments: Array<[number, number, number, number]> = [];
  const v = (x: number, y: number) => values[y * nx + x];
  const cut = (a: number, b: number) => (a === b ? 0.5 : (level - a) / (b - a));
  for (let y = 0; y < ny - 1; y += 1) {
    for (let x = 0; x < nx - 1; x += 1) {
      const a = v(x, y);
      const b = v(x + 1, y);
      const c = v(x + 1, y + 1);
      const d = v(x, y + 1);
      if (Number.isNaN(a) || Number.isNaN(b) || Number.isNaN(c) || Number.isNaN(d)) continue;
      const points: Array<[number, number]> = [];
      if ((a >= level) !== (b >= level)) points.push([x + cut(a, b), y]);
      if ((b >= level) !== (c >= level)) points.push([x + 1, y + cut(b, c)]);
      if ((c >= level) !== (d >= level)) points.push([x + 1 - cut(c, d), y + 1]);
      if ((d >= level) !== (a >= level)) points.push([x, y + 1 - cut(d, a)]);
      for (let p = 0; p + 1 < points.length; p += 2) {
        segments.push([points[p][0] * step, points[p][1] * step, points[p + 1][0] * step, points[p + 1][1] * step]);
      }
    }
  }
  return segments;
}

/** The edge of the dose grid on the plane, as segments between sampled and unsampled points. */
export function gridEdgeSegments(plane: DosePlane): Array<[number, number, number, number]> {
  const indicator = new Float32Array(plane.values.length);
  for (let i = 0; i < indicator.length; i += 1) indicator[i] = Number.isNaN(plane.values[i]) ? 0 : 1;
  return isolineSegments({ ...plane, values: indicator }, 0.5);
}

export function segmentsToPath(segments: Array<[number, number, number, number]>): string {
  return segments.map(([x1, y1, x2, y2]) => `M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`).join('');
}

/** Fixed colour map for the wash, from blue (low) through green and yellow to red (high). */
export function doseColour(fraction: number): [number, number, number] {
  const t = Math.min(1, Math.max(0, fraction));
  const stops: Array<[number, [number, number, number]]> = [
    [0, [0, 0, 255]],
    [0.25, [0, 200, 255]],
    [0.5, [0, 220, 0]],
    [0.75, [255, 220, 0]],
    [1, [255, 0, 0]],
  ];
  for (let s = 1; s < stops.length; s += 1) {
    const [t1, c1] = stops[s];
    const [t0, c0] = stops[s - 1];
    if (t <= t1) {
      const f = (t - t0) / (t1 - t0);
      return [Math.round(c0[0] + (c1[0] - c0[0]) * f), Math.round(c0[1] + (c1[1] - c0[1]) * f), Math.round(c0[2] + (c1[2] - c0[2]) * f)];
    }
  }
  return stops[stops.length - 1][1];
}

/** Diverging colour map of a difference, from blue (second lower) through none at 0 to red (second higher), for a fraction in [-1, 1]. */
export function differenceColour(fraction: number): [number, number, number] {
  const t = Math.min(1, Math.abs(fraction));
  const fade = Math.round(200 * (1 - t));
  return fraction < 0 ? [0, fade, 255] : [255, fade, 0];
}

/** A smaller difference is storage rounding, not a difference: 0.01 Gy is the precision dose is shown at (SRS-069 T4). */
export const DIFFERENCE_FLOOR_GY = 0.01;

/**
 * Colour of one wash pixel, or null when it is not drawn: outside the grid, or below the display
 * threshold. A dose is thresholded against its maximum; a difference against its largest absolute
 * value, whatever its sign (SRS-069 T2), and never drawn below DIFFERENCE_FLOOR_GY.
 */
export function washColour(grid: DoseGrid, value: number, thresholdFraction: number): [number, number, number] | null {
  if (Number.isNaN(value)) return null;
  if (grid.derived?.operation === 'difference') {
    const largest = Math.max(Math.abs(grid.minDoseGy), Math.abs(grid.maxDoseGy));
    const threshold = Math.max(thresholdFraction * largest, DIFFERENCE_FLOOR_GY);
    if (Math.abs(value) < threshold) return null;
    if (largest <= threshold) return differenceColour(Math.sign(value));
    return differenceColour(Math.sign(value) * ((Math.abs(value) - threshold) / (largest - threshold)));
  }
  const threshold = thresholdFraction * grid.maxDoseGy;
  if (value < threshold || grid.maxDoseGy <= threshold) return null;
  return doseColour((value - threshold) / (grid.maxDoseGy - threshold));
}

/** Fixed isodose line colours by position in the level list (highest level first). */
export const ISODOSE_COLOURS = ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#00c7be', '#5ac8fa', '#af52de'];
