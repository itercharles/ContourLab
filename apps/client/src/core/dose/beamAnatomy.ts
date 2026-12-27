import type { ContourSlice, Structure, Volume } from '@contourlab/shared-types';
import { slabThickness } from '../structures/VolumeCalculator';
import { worldToContinuousVoxel } from '../rendering/threeDGeometry';
import { projectPoint, type BeamFrame } from './beamsEyeView';
import { isolineSegments } from './doseSampling';

/** The raster of a beam's eye view: nx by ny points `cell` mm apart, centred on the beam axis, the first row at the top. */
export interface BeamRaster {
  nx: number;
  ny: number;
  cell: number;
}

const STEP_MM = 2.5;

/**
 * The radiograph the CT gives from the source: the attenuation summed along each ray, scaled to 0..255.
 * It is a picture to orient by, not a measurement.
 */
export function radiograph(volume: Volume, frame: BeamFrame, { nx, ny, cell }: BeamRaster): Uint8ClampedArray {
  const [dimX, dimY, dimZ] = volume.dimensions;
  const { pixelData } = volume;
  const { isocenter: iso, x, y, towardSource: t, sad } = frame;
  const source = worldToContinuousVoxel([iso[0] + t[0] * sad, iso[1] + t[1] * sad, iso[2] + t[2] * sad], volume);
  const at = (u: number, v: number) => worldToContinuousVoxel([iso[0] + x[0] * u + y[0] * v, iso[1] + x[1] * u + y[1] * v, iso[2] + x[2] * u + y[2] * v], volume);
  // The map from the raster to voxels is linear, so three points give all rays.
  const u0 = (-(nx - 1) / 2) * cell;
  const v0 = ((ny - 1) / 2) * cell;
  const corner = at(u0, v0);
  const alongU = at(u0 + cell, v0).map((value, i) => value - corner[i]);
  const alongV = at(u0, v0 - cell).map((value, i) => value - corner[i]);
  const sums = new Float32Array(nx * ny);
  const slice = dimX * dimY;
  const top = [dimX - 0.5, dimY - 0.5, dimZ - 0.5];
  for (let row = 0; row < ny; row += 1) {
    for (let column = 0; column < nx; column += 1) {
      const d0 = corner[0] + alongU[0] * column + alongV[0] * row - source[0];
      const d1 = corner[1] + alongU[1] * column + alongV[1] * row - source[1];
      const d2 = corner[2] + alongU[2] * column + alongV[2] * row - source[2];
      // The part of the ray inside the voxels, as fractions of the way from the source to the isocenter plane.
      let from = 0;
      let to = Infinity;
      for (let a = 0; a < 3; a += 1) {
        const d = a === 0 ? d0 : a === 1 ? d1 : d2;
        if (Math.abs(d) < 1e-9) {
          if (source[a] < -0.5 || source[a] > top[a]) to = -1;
          continue;
        }
        const one = (-0.5 - source[a]) / d;
        const other = (top[a] - source[a]) / d;
        from = Math.max(from, Math.min(one, other));
        to = Math.min(to, Math.max(one, other));
      }
      if (to <= from) continue;
      const step = STEP_MM / Math.hypot(sad, u0 + column * cell, v0 - row * cell);
      let sum = 0;
      for (let f = from + step / 2; f < to; f += step) {
        const i = (source[0] + d0 * f + 0.5) | 0;
        const j = (source[1] + d1 * f + 0.5) | 0;
        const k = (source[2] + d2 * f + 0.5) | 0;
        if (i >= dimX || j >= dimY || k >= dimZ) continue;
        const hu = pixelData[k * slice + j * dimX + i];
        if (hu > -900) sum += hu + 1000;
      }
      sums[row * nx + column] = sum;
    }
  }
  const lit = sums.filter((value) => value > 0).sort();
  const grey = new Uint8ClampedArray(nx * ny);
  if (lit.length === 0) return grey;
  const low = lit[Math.floor(lit.length * 0.02)];
  const high = lit[Math.floor(lit.length * 0.995)];
  const span = Math.max(high - low, high * 0.05, 1);
  for (let p = 0; p < grey.length; p += 1) grey[p] = sums[p] > 0 ? 20 + (Math.max(0, sums[p] - low) / span) * 190 : 0;
  return grey;
}

type Pixel = [number, number];

/** Marks the raster points inside a polygon (even-odd). */
function fill(polygon: Pixel[], mask: Float32Array, nx: number, ny: number): void {
  let lowest = Infinity;
  let highest = -Infinity;
  for (const [, y] of polygon) { lowest = Math.min(lowest, y); highest = Math.max(highest, y); }
  const crossings: number[] = [];
  for (let row = Math.max(0, Math.ceil(lowest)); row <= Math.min(ny - 1, Math.floor(highest)); row += 1) {
    crossings.length = 0;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
      const [x1, y1] = polygon[i];
      const [x2, y2] = polygon[j];
      if (y1 <= row !== y2 <= row) crossings.push(x1 + ((row - y1) / (y2 - y1)) * (x2 - x1));
    }
    crossings.sort((a, b) => a - b);
    for (let c = 0; c + 1 < crossings.length; c += 2) {
      const end = Math.min(nx - 1, Math.floor(crossings[c + 1]));
      for (let column = Math.max(0, Math.ceil(crossings[c])); column <= end; column += 1) mask[row * nx + column] = 1;
    }
  }
}

/** The contour's points as a flat face of its slab, those within one and a half raster cells of the last one left out. */
function face(contour: ContourSlice, z: number, frame: BeamFrame, keep: number[], raster: BeamRaster): Pixel[] | null {
  const pixels: Pixel[] = [];
  for (const i of keep) {
    const p = projectPoint(frame, contour.points[i], contour.points[i + 1], z);
    if (!p) return null;
    pixels.push([p[0] / raster.cell + (raster.nx - 1) / 2, (raster.ny - 1) / 2 - p[1] / raster.cell]);
  }
  return pixels;
}

/**
 * The outline of a structure as the source sees it, as line segments in raster points. Each contour
 * stands for the slab of its slice. Holes are not shown: from the side they are covered.
 */
export function silhouette(structure: Structure, slicePositions: number[], fallbackThickness: number, frame: BeamFrame, raster: BeamRaster): Array<[number, number, number, number]> {
  const { nx, ny, cell } = raster;
  const mask = new Float32Array(nx * ny);
  for (const contour of structure.contours) {
    if (!contour.isClosed || contour.points.length < 9) continue;
    const { points } = contour;
    const keep = [0];
    for (let i = 3; i < points.length; i += 3) {
      const last = keep[keep.length - 1];
      if (Math.hypot(points[i] - points[last], points[i + 1] - points[last + 1]) >= 1.5 * cell) keep.push(i);
    }
    const half = slabThickness(contour.slicePosition, slicePositions, fallbackThickness) / 2;
    const near = face(contour, contour.slicePosition - half, frame, keep, raster);
    const far = face(contour, contour.slicePosition + half, frame, keep, raster);
    if (!near || !far) continue;
    fill(near, mask, nx, ny);
    fill(far, mask, nx, ny);
    for (let i = 0, j = keep.length - 1; i < keep.length; j = i, i += 1) fill([near[j], near[i], far[i], far[j]], mask, nx, ny);
  }
  // The mean of a point and its neighbours takes the steps of the raster off the line. Only the part
  // of the raster around the structure is looked at: most structures are small.
  let [left, right, upper, lower] = [nx, -1, ny, -1];
  for (let row = 0; row < ny; row += 1) {
    const first = mask.indexOf(1, row * nx);
    if (first < 0) break;
    if (first >= (row + 1) * nx) continue;
    left = Math.min(left, first - row * nx);
    right = Math.max(right, mask.lastIndexOf(1, (row + 1) * nx - 1) - row * nx);
    upper = Math.min(upper, row);
    lower = row;
  }
  if (right < 0) return [];
  left = Math.max(0, left - 2);
  upper = Math.max(0, upper - 2);
  const width = Math.min(nx - 1, right + 2) - left + 1;
  const height = Math.min(ny - 1, lower + 2) - upper + 1;
  const soft = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      for (let r = -1; r <= 1; r += 1) for (let c = -1; c <= 1; c += 1) {
        sum += mask[Math.min(ny - 1, Math.max(0, upper + y + r)) * nx + Math.min(nx - 1, Math.max(0, left + x + c))];
      }
      soft[y * width + x] = sum / 9;
    }
  }
  return isolineSegments({ values: soft, nx: width, ny: height, step: 1 }, 0.5)
    .map(([x1, y1, x2, y2]) => [x1 + left, y1 + upper, x2 + left, y2 + upper]);
}
