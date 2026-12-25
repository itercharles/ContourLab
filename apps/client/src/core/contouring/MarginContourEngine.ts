import type { ContourSlice, Volume } from '@contourlab/shared-types';
import { distanceTo, type InterpolationFrame } from './InterpolationEngine';
import {
  contoursWithoutFrame,
  maskToContourSlices,
  rasterizeContoursToMask,
  sliceContoursAtPosition,
  sliceTolerance,
} from './sliceMask';

function computeFilledBounds(mask: Uint8Array, width: number, height: number): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} | null {
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;

  for (let yIndex = 0; yIndex < height; yIndex += 1) {
    for (let xIndex = 0; xIndex < width; xIndex += 1) {
      if (mask[yIndex * width + xIndex] !== 1) continue;
      minX = Math.min(minX, xIndex);
      maxX = Math.max(maxX, xIndex);
      minY = Math.min(minY, yIndex);
      maxY = Math.max(maxY, yIndex);
    }
  }

  if (maxX < minX || maxY < minY) {
    return null;
  }

  return { minX, maxX, minY, maxY };
}

/** A mask cut to its filled part and a border, with the distance in mm of each pixel to the shape or out of it. */
interface DistanceField {
  x0: number;
  y0: number;
  width: number;
  height: number;
  distance: Float64Array;
}

/**
 * The distance to the nearest filled pixel (`to` = 1) or empty one (`to` = 0), for the pixels within
 * `border_mm` of the shape. The border is empty, also where it lies outside the image.
 */
function distanceField(mask: Uint8Array, volume: Volume, border_mm: number, to: 0 | 1): DistanceField | null {
  const [imageWidth, imageHeight] = volume.dimensions;
  const bounds = computeFilledBounds(mask, imageWidth, imageHeight);
  if (!bounds) return null;
  const borderX = Math.ceil(border_mm / volume.spacing[0]) + 1;
  const borderY = Math.ceil(border_mm / volume.spacing[1]) + 1;
  const x0 = bounds.minX - borderX;
  const y0 = bounds.minY - borderY;
  const width = bounds.maxX + borderX - x0 + 1;
  const height = bounds.maxY + borderY - y0 + 1;
  const cut = new Uint8Array(width * height);
  for (let y = bounds.minY; y <= bounds.maxY; y += 1) {
    const row = y * imageWidth;
    cut.set(mask.subarray(row + bounds.minX, row + bounds.maxX + 1), (y - y0) * width + borderX);
  }
  return { x0, y0, width, height, distance: distanceTo(cut, width, height, [volume.spacing[0], volume.spacing[1]], to) };
}

export interface MarginResult {
  contours: ContourSlice[];
  /** Image slices that have a contour in the result and none in the source, and the other way round. */
  slicesAdded: number;
  slicesRemoved: number;
  /** Image slices without a contour between the first and last drawn one. They count as empty. */
  undrawnBetween: number;
  /** The structure would grow past the first or last image. */
  cutAtImageEnd: boolean;
}

const ROUNDING_MM = 1e-6;

/**
 * The structure grown (positive margin) or shrunk (negative) by the same distance in all directions, on
 * every image slice. A voxel belongs to the grown structure when the centre of a voxel of the source lies
 * within the margin, and is left in the shrunk one when none outside the source does. A source slice at a
 * distance d so reaches sqrt(margin^2 - d^2) into the plane. Contours on slices that match no image are
 * kept as they are.
 */
export function computeMarginContoursForStructure(
  contours: ContourSlice[],
  frames: InterpolationFrame[],
  volume: Volume,
  marginMm: number
): MarginResult {
  const tolerance = sliceTolerance(volume);
  const [width, height] = volume.dimensions;
  const margin_mm = Math.abs(marginMm);
  const grow = marginMm > 0;
  const slices = [...frames].sort((a, b) => a.sliceLocation - b.sliceLocation);
  const z = slices.map((frame) => frame.sliceLocation);
  const sources = z.map((position) => sliceContoursAtPosition(contours, position, tolerance));
  const drawn = sources.flatMap((onSlice, index) => (onSlice.length > 0 ? [index] : []));
  const masks = sources.map((onSlice) =>
    grow ? new Uint8Array(width * height) : onSlice.length > 0 ? rasterizeContoursToMask(onSlice, volume) : null
  );

  /** The slices a slice reaches, with how far it reaches in their plane. */
  const reached = (from: number) =>
    z.flatMap((position, index) => {
      const distance = Math.abs(position - z[from]);
      return distance <= margin_mm + ROUNDING_MM
        ? [{ index, inPlane_mm: Math.sqrt(Math.max(0, margin_mm ** 2 - distance ** 2)) + ROUNDING_MM }]
        : [];
    });

  for (const from of drawn) {
    const field = distanceField(rasterizeContoursToMask(sources[from], volume), volume, grow ? margin_mm : 0, grow ? 1 : 0);
    for (const { index, inPlane_mm } of reached(from)) {
      const mask = masks[index];
      if (!mask) continue;
      if (!field) {
        if (!grow) mask.fill(0);
        continue;
      }
      if (grow) {
        for (let y = Math.max(0, field.y0); y < Math.min(height, field.y0 + field.height); y += 1) {
          for (let x = Math.max(0, field.x0); x < Math.min(width, field.x0 + field.width); x += 1) {
            if (field.distance[(y - field.y0) * field.width + x - field.x0] <= inPlane_mm) mask[y * width + x] = 1;
          }
        }
      } else {
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            if (mask[y * width + x] === 0) continue;
            const column = x - field.x0;
            const row = y - field.y0;
            const inField = column >= 0 && column < field.width && row >= 0 && row < field.height;
            if (!inField || field.distance[row * field.width + column] <= inPlane_mm) mask[y * width + x] = 0;
          }
        }
      }
    }
  }

  const last = z.length - 1;
  // The next slice past the images, as far away as the last two are apart. No structure is known there.
  const past = last > 0 ? [2 * z[0] - z[1], 2 * z[last] - z[last - 1]] : [];
  if (!grow) {
    const empty = [...z.filter((_, index) => sources[index].length === 0), ...past];
    z.forEach((position, index) => {
      if (empty.some((other) => Math.abs(other - position) <= margin_mm + ROUNDING_MM)) masks[index]?.fill(0);
    });
  }

  const computed = slices.flatMap((frame, index) => {
    const mask = masks[index];
    return mask ? maskToContourSlices(mask, volume, frame.sliceLocation, frame.sopInstanceUID) : [];
  });
  const unmatched = contoursWithoutFrame(contours, z, tolerance);

  const filled = new Set(computed.map((contour) => contour.slicePosition));
  const before = new Set(drawn.map((index) => z[index]));
  return {
    contours: [...computed, ...unmatched].sort((a, b) => a.slicePosition - b.slicePosition),
    slicesAdded: [...filled].filter((position) => !before.has(position)).length,
    slicesRemoved: [...before].filter((position) => !filled.has(position)).length,
    undrawnBetween: drawn.length > 0 ? drawn[drawn.length - 1] - drawn[0] + 1 - drawn.length : 0,
    cutAtImageEnd: grow && drawn.some((index) => past.some((other) => Math.abs(other - z[index]) <= margin_mm + ROUNDING_MM)),
  };
}
