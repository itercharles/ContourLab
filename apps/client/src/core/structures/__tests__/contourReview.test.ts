import { describe, expect, it } from 'vitest';
import type { ContourSlice } from '@contourlab/shared-types';
import {
  findAdjacentReviewSlice,
  getReviewSlices,
  resolveContourReviewScrollDelta,
  resolveScrollDeltaToSlice,
} from '../contourReview';

function makeContour(slicePosition: number, sopInstanceUID = `sop-${slicePosition}`): ContourSlice {
  return {
    referencedSOPInstanceUID: sopInstanceUID,
    slicePosition,
    points: new Float32Array([0, 0, slicePosition, 1, 0, slicePosition, 1, 1, slicePosition]),
    isClosed: true,
  };
}

const FRAMES = Array.from({ length: 21 }, (_, index) => ({ index, sliceLocation: index }));

describe('contour review navigation @links:SRS-011,SYS-009', () => {
  it('returns unique review slices sorted by slice position @testing:T1', () => {
    expect(getReviewSlices([
      makeContour(10),
      makeContour(0),
      makeContour(10),
    ])).toEqual([
      { referencedSOPInstanceUID: 'sop-0', slicePosition: 0 },
      { referencedSOPInstanceUID: 'sop-10', slicePosition: 10 },
    ]);
  });

  it('finds the next contour slice and wraps around @testing:T2', () => {
    const contours = [makeContour(0), makeContour(10), makeContour(20)];

    expect(findAdjacentReviewSlice(contours, FRAMES, 9, 'next')?.slicePosition).toBe(10);
    expect(findAdjacentReviewSlice(contours, FRAMES, 20, 'next')?.slicePosition).toBe(0);
  });

  it('finds the previous contour slice and wraps around @testing:T3', () => {
    const contours = [makeContour(0), makeContour(10), makeContour(20)];

    expect(findAdjacentReviewSlice(contours, FRAMES, 11, 'previous')?.slicePosition).toBe(10);
    expect(findAdjacentReviewSlice(contours, FRAMES, 0, 'previous')?.slicePosition).toBe(20);
  });

  it('resolves scroll delta to the closest image frame for the review target @testing:T4', () => {
    const contours = [makeContour(0), makeContour(10), makeContour(20)];
    const frames = [
      { index: 0, sliceLocation: 0 },
      { index: 1, sliceLocation: 10 },
      { index: 2, sliceLocation: 20 },
    ];

    expect(resolveContourReviewScrollDelta(contours, frames, 0, 'next')).toEqual({
      targetSlice: { referencedSOPInstanceUID: 'sop-10', slicePosition: 10 },
      scrollDelta: 1,
    });
  });

  it('resolves direct scroll delta to a requested slice position @testing:T5', () => {
    const frames = [
      { index: 0, sliceLocation: 0 },
      { index: 1, sliceLocation: 10 },
      { index: 2, sliceLocation: 20 },
    ];

    expect(resolveScrollDeltaToSlice(frames, 0, 20)).toBe(2);
    expect(resolveScrollDeltaToSlice(frames, 20, 10)).toBe(-1);
  });
});

describe('contour positions that differ from the images by rounding @links:SRS-011', () => {
  // As stored by another system: every contour a little above or below its image.
  const offsets = [0.00003, -0.00003];
  const frames = [-45.3, -42.8, -40.3].map((sliceLocation, index) => ({ index, sliceLocation }));

  it.each(offsets)('moves one image at a time in both directions with an offset of %s mm @testing:T6', (offset) => {
    const contours = frames.map((frame) => makeContour(frame.sliceLocation + offset, `sop-${frame.index}`));
    const step = (from: number, direction: 'next' | 'previous') =>
      resolveContourReviewScrollDelta(contours, frames, frames[from].sliceLocation, direction)?.scrollDelta;

    expect([step(0, 'next'), step(1, 'next'), step(2, 'next')]).toEqual([1, 1, -2]);
    expect([step(2, 'previous'), step(1, 'previous'), step(0, 'previous')]).toEqual([-1, -1, 2]);
  });

  it('counts an outline and its hole on one image as one slice @testing:T7', () => {
    const contours = [makeContour(-45.3, 'sop-0'), makeContour(-45.300000000000004, 'sop-0'), makeContour(-42.8, 'sop-1')];
    expect(getReviewSlices(contours)).toHaveLength(2);
  });
});
