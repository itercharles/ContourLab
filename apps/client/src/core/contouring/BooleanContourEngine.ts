import type { ContourSlice, Volume } from '@contourlab/shared-types';
import type { InterpolationFrame } from './InterpolationEngine';
import { groupPieces, placeOnSlice, redrawSlice } from './slicePieces';
import {
  contoursWithoutFrame,
  rasterizeContoursToMask,
  sliceContoursAtPosition,
  sliceTolerance,
} from './sliceMask';

export type BooleanOperation = 'union' | 'intersect' | 'subtract';

function combineMasks(
  sourceMask: Uint8Array,
  targetMask: Uint8Array,
  operation: BooleanOperation
): Uint8Array {
  const next = new Uint8Array(sourceMask.length);
  for (let index = 0; index < sourceMask.length; index += 1) {
    const source = sourceMask[index] === 1;
    const target = targetMask[index] === 1;
    next[index] = operation === 'union'
      ? Number(source || target)
      : operation === 'intersect'
        ? Number(source && target)
        : Number(source && !target);
  }
  return next;
}

function combineOnSlice(
  source: ContourSlice[],
  target: ContourSlice[],
  volume: Volume,
  operation: BooleanOperation,
  frame: InterpolationFrame
): ContourSlice[] {
  const sourceMask = rasterizeContoursToMask(source, volume);
  const targetMask = rasterizeContoursToMask(target, volume);
  const isRemoved =
    operation === 'union' ? null : (pixel: number) => targetMask[pixel] === (operation === 'subtract' ? 1 : 0);
  return (
    redrawSlice(
      source,
      volume,
      sourceMask,
      combineMasks(sourceMask, targetMask, operation),
      isRemoved,
      frame.sliceLocation,
      frame.sopInstanceUID
    ) ?? source.map((contour) => placeOnSlice(contour, frame.sliceLocation, frame.sopInstanceUID))
  );
}

/** As combineOnSlice, but pieces of either structure that lie apart from the other one are taken over as drawn. */
function uniteOnSlice(source: ContourSlice[], target: ContourSlice[], volume: Volume, frame: InterpolationFrame): ContourSlice[] {
  const ofSource = new Set(source);
  return groupPieces([...source, ...target], volume).flatMap((group) => {
    const own = group.filter((contour) => ofSource.has(contour));
    const other = group.filter((contour) => !ofSource.has(contour));
    return own.length === 0 || other.length === 0
      ? group.map((contour) => placeOnSlice(contour, frame.sliceLocation, frame.sopInstanceUID))
      : combineOnSlice(own, other, volume, 'union', frame);
  });
}

// The structure's new contours: the result on every slice that has an image frame (every outline
// and hole of it, possibly several per slice), plus the source's own contours on slices that match
// no frame, which are kept as they are rather than deleted.
export function computeBooleanContoursForStructure(
  sourceContours: ContourSlice[],
  targetContours: ContourSlice[],
  frames: InterpolationFrame[],
  volume: Volume,
  operation: BooleanOperation
): ContourSlice[] {
  const tolerance = sliceTolerance(volume);

  const computed = frames.flatMap((frame) => {
    const sourceOnSlice = sliceContoursAtPosition(sourceContours, frame.sliceLocation, tolerance);
    const targetOnSlice = sliceContoursAtPosition(targetContours, frame.sliceLocation, tolerance);
    if (sourceOnSlice.length === 0 && targetOnSlice.length === 0) return [];

    return operation === 'union'
      ? uniteOnSlice(sourceOnSlice, targetOnSlice, volume, frame)
      : combineOnSlice(sourceOnSlice, targetOnSlice, volume, operation, frame);
  });

  const unmatched = contoursWithoutFrame(
    sourceContours,
    frames.map((frame) => frame.sliceLocation),
    tolerance
  );

  return [...computed, ...unmatched].sort((a, b) => a.slicePosition - b.slicePosition);
}
