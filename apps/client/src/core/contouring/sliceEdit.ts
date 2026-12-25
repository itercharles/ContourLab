import type { ContourSlice, Volume } from '@contourlab/shared-types';
import { voxelToWorld, worldToContinuousVoxel } from '../rendering/threeDGeometry';
import type { WorldPoint } from './contourOverlayUtils';
import { redrawSlice } from './slicePieces';
import { rasterizeContoursToMask, sliceTolerance } from './sliceMask';

// Edits on one axial slice: a brush or eraser stroke (the area a circle sweeps along a path) or a
// drawn outline, added to or removed from the structure's contours on that slice through the same
// voxel mask as the boolean, margin and plane edits. Other slices are returned untouched.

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

function isInsidePolygon(polygon: Vec2[], x: number, y: number): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const [xi, yi] = polygon[index];
    const [xj, yj] = polygon[previous];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || Number.EPSILON) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function isOnSlice(contour: ContourSlice, slicePosition: number, tolerance: number): boolean {
  return contour.isClosed && contour.points.length >= 9 && Math.abs(contour.slicePosition - slicePosition) <= tolerance;
}

/** The structure's mask on one axial slice, as the axial view shows it (only that slice's own contours). */
export function sliceMaskAt(contours: ContourSlice[], volume: Volume, slicePosition: number): Uint8Array {
  const tolerance = sliceTolerance(volume);
  return rasterizeContoursToMask(contours.filter((contour) => isOnSlice(contour, slicePosition, tolerance)), volume);
}

/** The mask of a region on the slice grid of `volume`. */
export function regionMask(region: SliceRegion, volume: Volume, slicePosition: number): Uint8Array {
  const [width, height] = volume.dimensions;
  const mask = new Uint8Array(width * height);
  const k = worldToContinuousVoxel([volume.origin[0], volume.origin[1], slicePosition], volume)[2];

  if (region.kind === 'sweep') {
    if (region.path.length === 0 || region.radiusMm <= 0) return mask;
    const voxels = region.path.map((point) => worldToContinuousVoxel(point, volume));
    const reachI = region.radiusMm / Math.abs(volume.spacing[0]);
    const reachJ = region.radiusMm / Math.abs(volume.spacing[1]);
    const iMin = Math.max(0, Math.ceil(Math.min(...voxels.map((v) => v[0])) - reachI));
    const iMax = Math.min(width - 1, Math.floor(Math.max(...voxels.map((v) => v[0])) + reachI));
    const jMin = Math.max(0, Math.ceil(Math.min(...voxels.map((v) => v[1])) - reachJ));
    const jMax = Math.min(height - 1, Math.floor(Math.max(...voxels.map((v) => v[1])) + reachJ));
    const path = region.path.map((point) => [point[0], point[1]]);
    for (let j = jMin; j <= jMax; j += 1) {
      for (let i = iMin; i <= iMax; i += 1) {
        const world = voxelToWorld([i, j, k], volume);
        if (isWithinPath([world[0], world[1]], path, region.radiusMm)) mask[j * width + i] = 1;
      }
    }
    return mask;
  }

  const polygon: Vec2[] = region.points.map((point) => {
    const voxel = worldToContinuousVoxel(point, volume);
    return [voxel[0], voxel[1]];
  });
  if (polygon.length < 3) return mask;
  const iMin = Math.max(0, Math.ceil(Math.min(...polygon.map((p) => p[0]))));
  const iMax = Math.min(width - 1, Math.floor(Math.max(...polygon.map((p) => p[0]))));
  const jMin = Math.max(0, Math.ceil(Math.min(...polygon.map((p) => p[1]))));
  const jMax = Math.min(height - 1, Math.floor(Math.max(...polygon.map((p) => p[1]))));
  for (let j = jMin; j <= jMax; j += 1) {
    for (let i = iMin; i <= iMax; i += 1) {
      if (isInsidePolygon(polygon, i, j)) mask[j * width + i] = 1;
    }
  }
  return mask;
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
  const start = sliceMaskAt(contours, volume, target.slicePosition);
  const area = regionMask(region, volume, target.slicePosition);
  const next = new Uint8Array(start.length);
  for (let index = 0; index < start.length; index += 1) {
    const value = operation === 'add' ? start[index] | area[index] : start[index] & (area[index] ^ 1);
    next[index] = value;
  }

  const kept = contours.filter((contour) => !isOnSlice(contour, target.slicePosition, tolerance));
  const written = redrawSlice(
    contours.filter((contour) => isOnSlice(contour, target.slicePosition, tolerance)),
    volume,
    start,
    next,
    operation === 'subtract' ? (pixel) => area[pixel] === 1 : null,
    target.slicePosition,
    target.sopInstanceUID
  );
  if (!written) return null;
  return [...kept, ...written].sort((a, b) => a.slicePosition - b.slicePosition);
}

/** Whether a drawn outline covers any pixel of the structure on that slice. */
export function outlineTouchesSlice(
  contours: ContourSlice[],
  volume: Volume,
  slicePosition: number,
  points: WorldPoint[]
): boolean {
  const start = sliceMaskAt(contours, volume, slicePosition);
  const area = regionMask({ kind: 'outline', points }, volume, slicePosition);
  for (let index = 0; index < start.length; index += 1) {
    if (start[index] && area[index]) return true;
  }
  return false;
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
