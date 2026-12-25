import type { ContourSlice, Volume } from '@contourlab/shared-types';
import { worldToContinuousVoxel } from '../rendering/threeDGeometry';
import { maskToContourSlices, rasterizeContoursToMask } from './sliceMask';

// An edit in the sagittal or coronal view is worked out on the voxel mask of a slice, and contours traced
// from a mask follow its pixels. Only the pieces an edit reaches are traced again; the others keep the outlines they were drawn with.

type Box = [minI: number, minJ: number, maxI: number, maxJ: number];

function voxelsOf(contour: ContourSlice, volume: Volume): Array<[number, number]> {
  const voxels: Array<[number, number]> = [];
  for (let index = 0; index < contour.points.length; index += 3) {
    const [i, j] = worldToContinuousVoxel(
      [contour.points[index], contour.points[index + 1], contour.points[index + 2]],
      volume
    );
    voxels.push([i, j]);
  }
  return voxels;
}

const joined = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const isNear = (a: Box, b: Box) => a[0] - 1 <= b[2] && b[0] - 1 <= a[2] && a[1] - 1 <= b[3] && b[1] - 1 <= a[3];

/** The contours of one slice in groups that lie apart: an outline and its holes are always in one group. */
export function groupPieces(contours: ContourSlice[], volume: Volume): ContourSlice[][] {
  let groups: Array<{ box: Box; members: ContourSlice[] }> = [];
  for (const contour of contours) {
    let box: Box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [i, j] of voxelsOf(contour, volume)) box = joined(box, [i, j, i, j]);
    const members = [contour];
    // A larger box can reach groups the smaller one did not.
    for (let near = groups.filter((group) => isNear(group.box, box)); near.length > 0; near = groups.filter((group) => isNear(group.box, box))) {
      for (const group of near) {
        box = joined(box, group.box);
        members.unshift(...group.members);
      }
      groups = groups.filter((group) => !near.includes(group));
    }
    groups.push({ box, members });
  }
  return groups.map((group) => group.members);
}

/** The pixels the outlines run through, at least one per half pixel of length. */
function outlinePixels(contours: ContourSlice[], volume: Volume): number[] {
  const [width, height] = volume.dimensions;
  const pixels = new Set<number>();
  for (const contour of contours) {
    const voxels = voxelsOf(contour, volume);
    voxels.forEach(([i, j], index) => {
      const [nextI, nextJ] = voxels[(index + 1) % voxels.length];
      const steps = Math.max(1, Math.ceil(2 * Math.max(Math.abs(nextI - i), Math.abs(nextJ - j))));
      for (let step = 0; step < steps; step += 1) {
        const column = Math.round(i + ((nextI - i) * step) / steps);
        const row = Math.round(j + ((nextJ - j) * step) / steps);
        if (column >= 0 && row >= 0 && column < width && row < height) pixels.add(row * width + column);
      }
    });
  }
  return [...pixels];
}

/** The contour on the given slice: itself when it is there already. */
export function placeOnSlice(contour: ContourSlice, slicePosition: number, referencedSOPInstanceUID: string): ContourSlice {
  if (contour.slicePosition === slicePosition && contour.referencedSOPInstanceUID === referencedSOPInstanceUID) return contour;
  const points = new Float32Array(contour.points);
  for (let index = 2; index < points.length; index += 3) points[index] = slicePosition;
  return { ...contour, points, slicePosition, referencedSOPInstanceUID };
}

/**
 * The contours of one slice after an edit that turns its mask `start` into `next`, or null when the edit
 * reaches none of them. A piece is traced again only when a pixel changes on it or next to it. `isRemoved`
 * tells which pixels the edit clears: a piece too thin to fill a pixel is taken away when it lies
 * altogether on such pixels.
 */
export function redrawSlice(
  contours: ContourSlice[],
  volume: Volume,
  start: Uint8Array,
  next: Uint8Array,
  isRemoved: (pixel: number) => boolean,
  slicePosition: number,
  referencedSOPInstanceUID: string
): ContourSlice[] | null {
  const [width, height] = volume.dimensions;
  const changed: number[] = [];
  for (let pixel = 0; pixel < next.length; pixel += 1) if (next[pixel] !== start[pixel]) changed.push(pixel);
  const byChange = new Uint8Array(changed.length > 0 ? next.length : 0);
  for (const pixel of changed) {
    const column = pixel % width;
    const row = Math.floor(pixel / width);
    for (let j = Math.max(0, row - 1); j <= Math.min(height - 1, row + 1); j += 1) {
      for (let i = Math.max(0, column - 1); i <= Math.min(width - 1, column + 1); i += 1) byChange[j * width + i] = 1;
    }
  }

  const rest = new Uint8Array(next);
  const kept: ContourSlice[] = [];
  let removed = false;
  const groups = groupPieces(contours, volume);
  for (const group of groups) {
    const outline = outlinePixels(group, volume);
    const mask = groups.length === 1 ? start : rasterizeContoursToMask(group, volume);
    const isThin = !mask.includes(1);
    if (isThin && outline.length > 0 && outline.every(isRemoved)) {
      removed = true;
      continue;
    }
    if (changed.length > 0 && (outline.some((pixel) => byChange[pixel] === 1) || mask.some((value, pixel) => value === 1 && byChange[pixel] === 1))) {
      continue;
    }
    kept.push(...group.map((contour) => placeOnSlice(contour, slicePosition, referencedSOPInstanceUID)));
    for (let pixel = 0; pixel < mask.length; pixel += 1) if (mask[pixel] === 1) rest[pixel] = 0;
  }
  if (changed.length === 0 && !removed) return null;
  // Without a changed pixel nothing is traced: every piece that was not removed is in `kept`.
  return [...kept, ...maskToContourSlices(rest, volume, slicePosition, referencedSOPInstanceUID)];
}
