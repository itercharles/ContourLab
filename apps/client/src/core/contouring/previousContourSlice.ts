import type { ContourSlice } from '@contourlab/shared-types';

export interface SeriesFrame {
  sopInstanceUID: string;
  sliceLocation: number;
}

/**
 * The contours of the nearest image slice before the one shown, in the order of the series, that has any.
 * Order is the series' own, not the sign of z, so it holds in every patient position.
 */
export function findPreviousContourSlice(
  contours: ContourSlice[],
  frames: SeriesFrame[],
  currentSopInstanceUID: string,
  tolerance: number
): { slicePosition: number; sopInstanceUID: string; contours: ContourSlice[] } | null {
  const currentIndex = frames.findIndex((frame) => frame.sopInstanceUID === currentSopInstanceUID);
  if (currentIndex <= 0) return null;

  for (let index = currentIndex - 1; index >= 0; index -= 1) {
    const frame = frames[index];
    const found = contours.filter(
      (contour) =>
        contour.referencedSOPInstanceUID === frame.sopInstanceUID ||
        Math.abs(contour.slicePosition - frame.sliceLocation) <= tolerance
    );
    if (found.length > 0) {
      return { slicePosition: frame.sliceLocation, sopInstanceUID: frame.sopInstanceUID, contours: found };
    }
  }
  return null;
}
