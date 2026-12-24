import { describe, expect, it } from 'vitest';
import type { Structure } from '@contourlab/shared-types';
import { analyzeContourQuality } from '../contourQuality';

function makeStructure(contours: Structure['contours']): Structure {
  return {
    id: 'structure-1',
    name: 'PTV',
    type: 'PTV',
    color: [0, 0, 255],
    contours,
    isVisible: true,
    isLocked: false,
  };
}

function squareContour(z: number, size: number, isClosed = true): Structure['contours'][number] {
  return {
    referencedSOPInstanceUID: `sop-${z}`,
    slicePosition: z,
    points: new Float32Array([
      0, 0, z,
      size, 0, z,
      size, size, z,
      0, size, z,
    ]),
    isClosed,
  };
}

describe('analyzeContourQuality @links:SRS-013', () => {
  it('reports empty structures as informational QA items @links:SYS-010 @testing:T1', () => {
    const summary = analyzeContourQuality(makeStructure([]), 2.5);

    expect(summary.warningCount).toBe(0);
    expect(summary.issues[0]).toEqual(expect.objectContaining({
      type: 'empty',
      severity: 'info',
    }));
  });

  it('detects open contours, slice gaps, and abrupt area changes @links:SYS-010 @testing:T2', () => {
    const summary = analyzeContourQuality(makeStructure([
      squareContour(0, 10),
      squareContour(5, 10, false),
      squareContour(10, 40),
    ]), 2.5);

    expect(summary.issues.map((issue) => issue.type)).toEqual(expect.arrayContaining([
      'open-contour',
      'slice-gap',
      'area-jump',
    ]));
    expect(summary.warningCount).toBeGreaterThanOrEqual(3);
  });

  it('detects centroid jumps and contours outside image bounds @links:SYS-010 @testing:T3', () => {
    const summary = analyzeContourQuality(
      makeStructure([
        squareContour(0, 10),
        {
          referencedSOPInstanceUID: 'sop-5',
          slicePosition: 5,
          points: new Float32Array([
            40, 0, 5,
            50, 0, 5,
            50, 10, 5,
            40, 10, 5,
          ]),
          isClosed: true,
        },
        {
          referencedSOPInstanceUID: 'sop-10',
          slicePosition: 10,
          points: new Float32Array([
            -2, 0, 10,
            8, 0, 10,
            8, 10, 10,
            -2, 10, 10,
          ]),
          isClosed: true,
        },
      ]),
      {
        sliceSpacingMm: 2.5,
        imageBounds: {
          minX: 0,
          maxX: 30,
          minY: 0,
          maxY: 30,
        },
      }
    );

    expect(summary.issues.map((issue) => issue.type)).toEqual(expect.arrayContaining([
      'centroid-jump',
      'out-of-bounds',
    ]));
  });

  it('skips disabled contour QA rules @testing:T4', () => {
    const summary = analyzeContourQuality(
      makeStructure([
        squareContour(0, 10),
        squareContour(5, 10, false),
      ]),
      {
        sliceSpacingMm: 2.5,
        enabledRules: {
          'open-contour': false,
        },
      }
    );

    expect(summary.issues.some((issue) => issue.type === 'open-contour')).toBe(false);
  });
});

describe('contour quality slice by slice @links:SRS-013', () => {
  const box = (x: number, z: number, size: number): Structure['contours'][number] => ({
    referencedSOPInstanceUID: `sop-${z}`,
    slicePosition: z,
    points: new Float32Array([x, 0, z, x + size, 0, z, x + size, size, z, x, size, z]),
    isClosed: true,
  });
  const inside = (z: number, size: number): Structure['contours'][number] => ({
    ...box(0, z, size),
    points: new Float32Array([5, 5, z, 5 + size, 5, z, 5 + size, 5 + size, z, 5, 5 + size, z]),
  });
  const slices = [0, 3, 6, 9];
  const issues = (contours: Structure['contours'], slicePositions?: number[]) =>
    analyzeContourQuality(makeStructure(contours), { sliceSpacingMm: 3, slicePositions }).issues
      .map(({ type, slicePosition }) => [type, slicePosition]);

  it('finds no jump in a ring or in a structure of two parts @testing:T8', () => {
    const ring = slices.flatMap((z) => [box(0, z, 40), inside(z, 10)]);
    const parts = slices.flatMap((z) => [box(0, z, 10), box(60, z, 30)]);

    expect(issues(ring)).toEqual([]);
    expect(issues(parts)).toEqual([]);
    expect(issues([...parts].reverse())).toEqual([]);
  });

  it('reports the slice where a part or a hole ends, once @testing:T9', () => {
    const partEnds = slices.flatMap((z) => (z < 6 ? [box(0, z, 20), box(60, z, 20)] : [box(0, z, 20)]));
    // A ring of 144 mm2 that becomes a full square of 1600 mm2 with the same outline and centre.
    const holeEnds = slices.flatMap((z) => (z < 6
      ? [box(0, z, 40), { ...inside(z, 38), points: new Float32Array([1, 1, z, 39, 1, z, 39, 39, z, 1, 39, z]) }]
      : [box(0, z, 40)]));

    expect(issues(partEnds)).toEqual([['centroid-jump', 6]]);
    expect(issues(holeEnds)).toEqual([['area-jump', 6]]);
  });

  it('finds gaps from the image slices, not from one spacing @testing:T10', () => {
    const uneven = [0, 2.5, 5, 7.5, 12.5, 17.5, 22.5];
    const on = (positions: number[]) => positions.map((z) => box(0, z, 20));

    expect(issues(on(uneven), uneven)).toEqual([]);
    expect(issues(on(uneven.filter((z) => z !== 2.5)), uneven)).toEqual([['slice-gap', 5]]);
    expect(issues(on(uneven.filter((z) => z !== 17.5)), [...uneven].reverse())).toEqual([['slice-gap', 22.5]]);
    expect(issues(on([0, 3, 9]))).toEqual([['slice-gap', 9]]);
  });
});
