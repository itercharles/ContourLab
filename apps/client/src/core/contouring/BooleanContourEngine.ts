import type { ContourSlice, Volume } from '@contourlab/shared-types';
import type { InterpolationFrame } from './InterpolationEngine';
import { clipSlice, toOutline } from './sliceClip';
import { placeOnSlice } from './slicePieces';
import {
  contoursWithoutFrame,
  sliceContoursAtPosition,
  sliceTolerance,
} from './sliceMask';

export type BooleanOperation = 'union' | 'intersect' | 'subtract';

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

    return (
      clipSlice(
        sourceOnSlice,
        targetOnSlice.map((contour) => toOutline(contour.points, volume)),
        targetOnSlice,
        volume,
        operation,
        frame.sliceLocation,
        frame.sopInstanceUID
      ) ?? sourceOnSlice.map((contour) => placeOnSlice(contour, frame.sliceLocation, frame.sopInstanceUID))
    );
  });

  const unmatched = contoursWithoutFrame(
    sourceContours,
    frames.map((frame) => frame.sliceLocation),
    tolerance
  );

  return [...computed, ...unmatched].sort((a, b) => a.slicePosition - b.slicePosition);
}
