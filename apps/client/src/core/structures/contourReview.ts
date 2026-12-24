import type { ContourSlice } from '@contourlab/shared-types';

export type ContourReviewDirection = 'previous' | 'next';

export interface ReviewSlice {
  slicePosition: number;
  referencedSOPInstanceUID: string;
}

export interface ReviewImageFrame {
  index: number;
  sliceLocation: number;
}

// Contours on one slice can differ in position by rounding, as their z is averaged over their points.
const SAME_SLICE_MM = 0.01;

export function getReviewSlices(contours: ContourSlice[]): ReviewSlice[] {
  const slices: ReviewSlice[] = [];
  for (const { slicePosition, referencedSOPInstanceUID } of [...contours].sort((a, b) => a.slicePosition - b.slicePosition)) {
    const last = slices.at(-1);
    if (last && slicePosition - last.slicePosition <= SAME_SLICE_MM) continue;
    slices.push({ slicePosition, referencedSOPInstanceUID });
  }
  return slices;
}

function closestFrame(frames: ReviewImageFrame[], slicePosition: number): ReviewImageFrame {
  return frames.reduce((closest, frame) =>
    Math.abs(frame.sliceLocation - slicePosition) < Math.abs(closest.sliceLocation - slicePosition) ? frame : closest
  );
}

/**
 * The next or previous slice with a contour, wrapping at the ends. Slices are compared by the image they
 * lie on: a contour a rounding error away from the image shown is on that image, not beyond it.
 */
export function findAdjacentReviewSlice(
  contours: ContourSlice[],
  frames: ReviewImageFrame[],
  currentSlicePosition: number,
  direction: ContourReviewDirection
): ReviewSlice | null {
  const slices = getReviewSlices(contours);
  if (slices.length === 0 || frames.length === 0) return null;
  const imagePosition = (position: number) => closestFrame(frames, position).sliceLocation;
  const current = imagePosition(currentSlicePosition);

  if (direction === 'next') {
    return slices.find((slice) => imagePosition(slice.slicePosition) > current) ?? slices[0];
  }
  return [...slices].reverse().find((slice) => imagePosition(slice.slicePosition) < current) ?? slices[slices.length - 1];
}

export function resolveContourReviewScrollDelta(
  contours: ContourSlice[],
  frames: ReviewImageFrame[],
  currentSlicePosition: number,
  direction: ContourReviewDirection
): { targetSlice: ReviewSlice; scrollDelta: number } | null {
  const targetSlice = findAdjacentReviewSlice(contours, frames, currentSlicePosition, direction);
  if (!targetSlice) return null;

  return {
    targetSlice,
    scrollDelta: resolveScrollDeltaToSlice(frames, currentSlicePosition, targetSlice.slicePosition),
  };
}

export function resolveScrollDeltaToSlice(
  frames: ReviewImageFrame[],
  currentSlicePosition: number,
  targetSlicePosition: number
): number {
  return closestFrame(frames, targetSlicePosition).index - closestFrame(frames, currentSlicePosition).index;
}
