import { describe, expect, it } from 'vitest';
import type { ContourSlice } from '@contourlab/shared-types';
import { findPreviousContourSlice, type SeriesFrame } from '../previousContourSlice';

function contour(uid: string, z: number): ContourSlice {
  return { referencedSOPInstanceUID: uid, slicePosition: z, points: new Float32Array([0, 0, z, 1, 0, z, 1, 1, z]), isClosed: true };
}

const frames = (zs: number[]): SeriesFrame[] => zs.map((z, i) => ({ sopInstanceUID: `uid-${i}`, sliceLocation: z }));

describe('findPreviousContourSlice @links:SRS-056 @links:SYS-004', () => {
  it('takes the nearest earlier slice that has contours @testing:T2', () => {
    const found = findPreviousContourSlice(
      [contour('uid-0', 0), contour('uid-2', 2)],
      frames([0, 1, 2, 3, 4]),
      'uid-4',
      0.01
    );
    expect(found?.sopInstanceUID).toBe('uid-2');
    expect(found?.contours).toHaveLength(1);
  });

  it('follows the order of the series, not the sign of z (feet first) @testing:T2', () => {
    const found = findPreviousContourSlice([contour('uid-1', 8), contour('uid-3', 6)], frames([9, 8, 7, 6, 5]), 'uid-4', 0.01);
    expect(found?.sopInstanceUID).toBe('uid-3');
  });

  it('returns null when no earlier slice has a contour or the slice is the first @testing:T4', () => {
    expect(findPreviousContourSlice([contour('uid-3', 3)], frames([0, 1, 2, 3, 4]), 'uid-2', 0.01)).toBeNull();
    expect(findPreviousContourSlice([contour('uid-0', 0)], frames([0, 1]), 'uid-0', 0.01)).toBeNull();
  });
});
