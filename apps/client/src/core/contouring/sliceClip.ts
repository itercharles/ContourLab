import type { ContourSlice, Volume } from '@contourlab/shared-types';
import { voxelToWorld, worldToContinuousVoxel } from '../rendering/threeDGeometry';
import type { WorldPoint } from './contourOverlayUtils';
import { clipOutlines, type ClipOperation, type Point } from './sliceOutlineClip';
import { placeOnSlice } from './slicePieces';

// Boolean operations and edits on one axial slice, on the outlines as drawn. Voxel coordinates honour the
// direction cosines, so prone and feet-first volumes need no special case.

// Outlines that nearly coincide leave shreds between them. A new outline thinner than this, in voxels, is one.
const THINNEST = 0.1;

export function toOutline(points: ArrayLike<number>, volume: Volume): Point[] {
  const outline: Point[] = [];
  for (let index = 0; index + 2 < points.length; index += 3) {
    const [i, j] = worldToContinuousVoxel([points[index], points[index + 1], points[index + 2]], volume);
    outline.push([i, j]);
  }
  return outline;
}

/** Twice the area over the length of the outline: about the width of a long thin shape. */
function widthOf(loop: Point[]): number {
  let area = 0;
  let length = 0;
  loop.forEach(([x, y], index) => {
    const [nextX, nextY] = loop[(index + 1) % loop.length];
    area += x * nextY - nextX * y;
    length += Math.hypot(nextX - x, nextY - y);
  });
  return length > 0 ? Math.abs(area) / length : 0;
}

/**
 * The contours of a slice after the operation, or null when it changes nothing. Outlines the operation does
 * not touch are returned as they are; `others` are the contours `otherOutlines` come from, when there are any.
 */
export function clipSlice(
  contours: ContourSlice[],
  otherOutlines: Point[][],
  others: ContourSlice[],
  volume: Volume,
  operation: ClipOperation,
  slicePosition: number,
  referencedSOPInstanceUID: string
): ContourSlice[] | null {
  const result = clipOutlines(contours.map((contour) => toOutline(contour.points, volume)), otherOutlines, operation);
  if (result.unchanged) return null;

  const k = worldToContinuousVoxel([volume.origin[0], volume.origin[1], slicePosition], volume)[2];
  const write = (loop: Point[]): ContourSlice => {
    const points = new Float32Array(loop.length * 3);
    loop.forEach(([i, j], index) => {
      const [x, y] = voxelToWorld([i, j, k], volume);
      points.set([x, y, slicePosition], index * 3);
    });
    return { referencedSOPInstanceUID, slicePosition, points, isClosed: true };
  };
  return [
    ...result.keptSource.map((index) => placeOnSlice(contours[index], slicePosition, referencedSOPInstanceUID)),
    ...result.keptOther.map((index) =>
      others[index] ? placeOnSlice(others[index], slicePosition, referencedSOPInstanceUID) : write(otherOutlines[index])
    ),
    ...result.loops.filter((loop) => widthOf(loop) >= THINNEST).map(write),
  ];
}

function uniteAll(shapes: Point[][][]): Point[][] {
  let current = shapes;
  while (current.length > 1) {
    const next: Point[][][] = [];
    for (let index = 0; index < current.length; index += 2) {
      const second = current[index + 1];
      if (!second) {
        next.push(current[index]);
        continue;
      }
      const { keptSource, keptOther, loops } = clipOutlines(current[index], second, 'union');
      next.push([...keptSource.map((k) => current[index][k]), ...keptOther.map((k) => second[k]), ...loops]);
    }
    current = next;
  }
  return current[0] ?? [];
}

/** The outlines of the area a circle sweeps along a path. */
export function sweepOutlines(path: WorldPoint[], radiusMm: number, volume: Volume): Point[][] {
  if (path.length === 0 || radiusMm <= 0) return [];
  // Corners close enough that the outline is within 1/50 voxel of the circle.
  const step = 0.02 * Math.min(Math.abs(volume.spacing[0]), Math.abs(volume.spacing[1]));
  const half = Math.min(64, Math.max(8, Math.ceil(Math.PI / 2 / Math.acos(Math.max(0, 1 - step / radiusMm)))));
  // The polygon has the area of the circle.
  const angle = Math.PI / half;
  const radius = radiusMm * Math.sqrt(angle / Math.sin(angle));
  const stops = path.length === 1 ? [path[0], path[0]] : path;
  const shapes = stops.slice(1).map((end, index) => {
    const start = stops[index];
    const heading = Math.atan2(end[1] - start[1], end[0] - start[0]);
    const points: number[] = [];
    for (const [centre, from] of [[end, heading - Math.PI / 2], [start, heading + Math.PI / 2]] as Array<[WorldPoint, number]>) {
      for (let corner = 0; corner <= half; corner += 1) {
        points.push(centre[0] + radius * Math.cos(from + corner * angle), centre[1] + radius * Math.sin(from + corner * angle), centre[2]);
      }
    }
    return [toOutline(points, volume)];
  });
  return uniteAll(shapes);
}

/** The part of the outlines within the image. */
export function withinImage(outlines: Point[][], volume: Volume): Point[][] {
  const right = volume.dimensions[0] - 0.5;
  const bottom = volume.dimensions[1] - 0.5;
  if (outlines.every((outline) => outline.every(([i, j]) => i >= -0.5 && j >= -0.5 && i <= right && j <= bottom))) return outlines;
  const image: Point[] = [[-0.5, -0.5], [right, -0.5], [right, bottom], [-0.5, bottom]];
  const { keptSource, keptOther, loops } = clipOutlines(outlines, [image], 'intersect');
  return [...keptSource.map((index) => outlines[index]), ...keptOther.map(() => image), ...loops];
}
