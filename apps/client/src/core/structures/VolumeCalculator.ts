import type { ContourSlice, Structure } from '@contourlab/shared-types';

const SAME_SLICE_MM = 0.01;

/** Signed shoelace area in mm², and the centroid times that area. */
function polygonMoments(points: Float32Array): { area: number; momentX: number; momentY: number } {
  const n = points.length / 3; // points are [x,y,z, x,y,z, ...]
  // Taken relative to the first point, so that precision does not depend on where the polygon lies.
  const x0 = points[0];
  const y0 = points[1];
  let twiceArea = 0;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const xi = points[i * 3] - x0;
    const yi = points[i * 3 + 1] - y0;
    const xj = points[j * 3] - x0;
    const yj = points[j * 3 + 1] - y0;
    const cross = xi * yj - xj * yi;
    twiceArea += cross;
    sumX += (xi + xj) * cross;
    sumY += (yi + yj) * cross;
  }
  const area = twiceArea / 2;
  return { area, momentX: sumX / 6 + x0 * area, momentY: sumY / 6 + y0 * area };
}

function contains(outer: Float32Array, x: number, y: number): boolean {
  const n = outer.length / 3;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
    const xi = outer[i * 3];
    const yi = outer[i * 3 + 1];
    const xj = outer[j * 3];
    const yj = outer[j * 3 + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || Number.EPSILON) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export interface SliceRegion {
  area_mm2: number;
  /** Undefined when the slice holds no area. */
  centroid?: { x: number; y: number };
}

/**
 * Area and centroid of the contours drawn on one slice. Contours nested inside one another alternate
 * between filled and hole (even-odd), as in the 3D mask and in the boolean and margin operations,
 * so a ring is its outer area minus the hole instead of the sum of the two.
 */
export function sliceRegion(contours: ContourSlice[]): SliceRegion {
  const usable = contours.filter((contour) => contour.points.length >= 9);
  let area = 0;
  let momentX = 0;
  let momentY = 0;
  for (const [index, contour] of usable.entries()) {
    const x = contour.points[0];
    const y = contour.points[1];
    const depth = usable.filter((other, otherIndex) => otherIndex !== index && contains(other.points, x, y)).length;
    const own = polygonMoments(contour.points);
    // The direction an outline was drawn in does not matter; its nesting does.
    const sign = (depth % 2 === 0 ? 1 : -1) * Math.sign(own.area);
    area += sign * own.area;
    momentX += sign * own.momentX;
    momentY += sign * own.momentY;
  }
  return area > 0
    ? { area_mm2: area, centroid: { x: momentX / area, y: momentY / area } }
    : { area_mm2: 0 };
}

/** The contours of a structure by slice, in ascending position. */
export function contoursBySlice(contours: ContourSlice[]): ContourSlice[][] {
  const slices = new Map<number, ContourSlice[]>();
  for (const contour of contours) {
    const key = Math.round(contour.slicePosition / SAME_SLICE_MM);
    const onSlice = slices.get(key);
    if (onSlice) onSlice.push(contour);
    else slices.set(key, [contour]);
  }
  return [...slices].sort(([a], [b]) => a - b).map(([, onSlice]) => onSlice);
}

function edgesCross(a: Float32Array, b: Float32Array): boolean {
  const side = (px: number, py: number, qx: number, qy: number, x: number, y: number) =>
    Math.sign((qx - px) * (y - py) - (qy - py) * (x - px));
  for (let i = 0; i < a.length; i += 3) {
    const j = (i + 3) % a.length;
    for (let k = 0; k < b.length; k += 3) {
      const l = (k + 3) % b.length;
      if (
        side(a[i], a[i + 1], a[j], a[j + 1], b[k], b[k + 1]) * side(a[i], a[i + 1], a[j], a[j + 1], b[l], b[l + 1]) < 0 &&
        side(b[k], b[k + 1], b[l], b[l + 1], a[i], a[i + 1]) * side(b[k], b[k + 1], b[l], b[l + 1], a[j], a[j + 1]) < 0
      ) {
        return true;
      }
    }
  }
  return false;
}

/** Whether contours on one slice lie inside or across one another, so that even-odd filling leaves something out. */
export function contoursOverlap(contours: ContourSlice[]): boolean {
  return contoursBySlice(contours).some((onSlice) =>
    onSlice.some((a, index) =>
      onSlice.slice(index + 1).some((b) =>
        contains(a.points, b.points[0], b.points[1]) ||
        contains(b.points, a.points[0], a.points[1]) ||
        edgesCross(a.points, b.points)
      )
    )
  );
}

/**
 * The thickness a slice stands for: half the distance to each neighbour, so slices of a series
 * whose spacing changes (2.5 mm in one region, 5 mm in another) each count for their own slab.
 * Falls back to the average thickness when the positions are not known or do not include the slice.
 */
export function slabThickness(position: number, positions: number[], fallback: number): number {
  if (positions.length < 2) return fallback;
  let nearest = 0;
  for (let i = 1; i < positions.length; i += 1) {
    if (Math.abs(positions[i] - position) < Math.abs(positions[nearest] - position)) nearest = i;
  }
  const below = nearest > 0 ? positions[nearest] - positions[nearest - 1] : undefined;
  const above = nearest < positions.length - 1 ? positions[nearest + 1] - positions[nearest] : undefined;
  if (Math.abs(positions[nearest] - position) > Math.max(below ?? 0, above ?? 0) / 2) return fallback;
  if (below !== undefined && above !== undefined) return (below + above) / 2;
  return below ?? above ?? fallback;
}

/**
 * Compute the volume of a structure in cm³ from its contour slices: the area of each slice (shoelace
 * formula, holes subtracted) times the thickness that slice stands for.
 *
 * @param slicePositions z positions of the image slices, when known, for a per-slice thickness;
 *   without them every slice counts for `sliceThickness_mm`.
 */
export function computeVolume(
  structure: Structure,
  sliceThickness_mm: number,
  slicePositions: number[] = []
): number {
  const positions = [...slicePositions].sort((a, b) => a - b);

  let totalVolume_mm3 = 0;
  for (const contours of contoursBySlice(structure.contours)) {
    const position = contours[0].slicePosition;
    totalVolume_mm3 += sliceRegion(contours).area_mm2 * slabThickness(position, positions, sliceThickness_mm);
  }

  return totalVolume_mm3 / 1000; // mm³ → cm³
}
