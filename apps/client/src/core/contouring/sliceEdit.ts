import type { ContourSlice, Volume } from '@contourlab/shared-types';
import type { WorldPoint } from './contourOverlayUtils';
import { clipOutlines, type Point } from './sliceOutlineClip';
import { clipSlice, sweepOutlines, toOutline, withinImage } from './sliceClip';
import { rasterizeContoursToMask, sliceTolerance } from './sliceMask';

// Edits on one axial slice: a brush or eraser stroke (the area a circle sweeps along a path) or a
// drawn outline, added to or removed from the structure's contours on that slice, on the outlines
// themselves like the boolean operations. Other slices are returned untouched.

export type SliceOperation = 'add' | 'subtract';

export type SliceRegion =
  | { kind: 'sweep'; path: WorldPoint[]; radiusMm: number }
  | { kind: 'outline'; points: WorldPoint[] };

export interface SliceTarget {
  slicePosition: number;
  sopInstanceUID: string;
}

type Vec2 = [number, number];

/** Squared distance from a point to a segment, in whatever units the coordinates are in. */
export function distanceSquaredToSegment(point: number[], start: number[], end: number[]): number {
  let lengthSquared = 0;
  let dot = 0;
  for (let axis = 0; axis < point.length; axis += 1) {
    const segment = end[axis] - start[axis];
    lengthSquared += segment * segment;
    dot += (point[axis] - start[axis]) * segment;
  }
  const t = lengthSquared > 0 ? Math.min(1, Math.max(0, dot / lengthSquared)) : 0;
  let distance = 0;
  for (let axis = 0; axis < point.length; axis += 1) {
    const nearest = start[axis] + t * (end[axis] - start[axis]);
    distance += (point[axis] - nearest) ** 2;
  }
  return distance;
}

/** Whether a point lies within radius of a path; a one-point path is a circle or sphere. */
export function isWithinPath(point: number[], path: number[][], radius: number): boolean {
  const radiusSquared = radius * radius;
  if (path.length === 1) return distanceSquaredToSegment(point, path[0], path[0]) <= radiusSquared;
  for (let index = 1; index < path.length; index += 1) {
    if (distanceSquaredToSegment(point, path[index - 1], path[index]) <= radiusSquared) return true;
  }
  return false;
}

function isOnSlice(contour: ContourSlice, slicePosition: number, tolerance: number): boolean {
  return contour.isClosed && contour.points.length >= 9 && Math.abs(contour.slicePosition - slicePosition) <= tolerance;
}

/** The structure's mask on one axial slice, as the axial view shows it (only that slice's own contours). */
export function sliceMaskAt(contours: ContourSlice[], volume: Volume, slicePosition: number): Uint8Array {
  const tolerance = sliceTolerance(volume);
  return rasterizeContoursToMask(contours.filter((contour) => isOnSlice(contour, slicePosition, tolerance)), volume);
}

function regionOutlines(region: SliceRegion, volume: Volume): Point[][] {
  const outlines =
    region.kind === 'sweep' ? sweepOutlines(region.path, region.radiusMm, volume) : [toOutline(region.points.flat(), volume)];
  return withinImage(outlines, volume);
}

/**
 * The structure's contours after a region is added to, or removed from, one axial slice; null when
 * the region reaches nothing. Contours on every other slice, and pieces on this one that the region does
 * not reach, are returned as they are.
 */
export function applySliceEdit(
  contours: ContourSlice[],
  target: SliceTarget,
  volume: Volume,
  region: SliceRegion,
  operation: SliceOperation
): ContourSlice[] | null {
  const tolerance = sliceTolerance(volume);
  const kept = contours.filter((contour) => !isOnSlice(contour, target.slicePosition, tolerance));
  const written = clipSlice(
    contours.filter((contour) => isOnSlice(contour, target.slicePosition, tolerance)),
    regionOutlines(region, volume),
    [],
    volume,
    operation === 'add' ? 'union' : 'subtract',
    target.slicePosition,
    target.sopInstanceUID
  );
  if (!written) return null;
  return [...kept, ...written].sort((a, b) => a.slicePosition - b.slicePosition);
}

/** Whether a drawn outline covers any part of the structure on that slice. */
export function outlineTouchesSlice(
  contours: ContourSlice[],
  volume: Volume,
  slicePosition: number,
  points: WorldPoint[]
): boolean {
  const tolerance = sliceTolerance(volume);
  const drawn = contours.filter((contour) => isOnSlice(contour, slicePosition, tolerance));
  const { keptSource, keptOther, loops } = clipOutlines(
    drawn.map((contour) => toOutline(contour.points, volume)),
    regionOutlines({ kind: 'outline', points }, volume),
    'intersect'
  );
  return keptSource.length + keptOther.length + loops.length > 0;
}

/**
 * Add or remove for a Brush stroke, decided where it starts on the mask the view shows (mask pixels
 * index the given grid, `centre` and `radius` are in its pixels): the centre on the structure adds
 * (pushes the edge out); off it with the circle touching the structure removes (pushes the edge in);
 * a circle touching nothing adds a new piece. Shift or the Eraser always removes.
 */
export function strokeOperation(
  mask: Uint8Array,
  width: number,
  height: number,
  centre: Vec2,
  radius: Vec2,
  forceSubtract: boolean
): SliceOperation {
  if (forceSubtract) return 'subtract';
  const ci = Math.round(centre[0]);
  const cj = Math.round(centre[1]);
  if (ci >= 0 && cj >= 0 && ci < width && cj < height && mask[cj * width + ci]) return 'add';
  const iMin = Math.max(0, Math.ceil(centre[0] - radius[0]));
  const iMax = Math.min(width - 1, Math.floor(centre[0] + radius[0]));
  const jMin = Math.max(0, Math.ceil(centre[1] - radius[1]));
  const jMax = Math.min(height - 1, Math.floor(centre[1] + radius[1]));
  for (let j = jMin; j <= jMax; j += 1) {
    for (let i = iMin; i <= iMax; i += 1) {
      const di = (i - centre[0]) / radius[0];
      const dj = (j - centre[1]) / radius[1];
      if (di * di + dj * dj <= 1 && mask[j * width + i]) return 'subtract';
    }
  }
  return 'add';
}
