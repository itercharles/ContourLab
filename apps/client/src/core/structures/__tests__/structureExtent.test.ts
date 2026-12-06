import { describe, it, expect } from 'vitest';
import { computeStructureExtent } from '../structureExtent';
import type { ContourSlice, Structure } from '@contourlab/shared-types';

function slice(z: number, points: number[]): ContourSlice {
  return { referencedSOPInstanceUID: `1.2.${z}`, slicePosition: z, points: new Float32Array(points), isClosed: true };
}

function structure(contours: ContourSlice[]): Structure {
  return { id: 's', name: 'S', type: 'OAR', color: [0, 200, 0], contours, isVisible: true, isLocked: false, volume_cc: 0 };
}

describe('computeStructureExtent', () => {
  it('@links:SRS-044 @testing:T1 takes the highest and lowest slice and the spread of every polygon', () => {
    const extent = computeStructureExtent(
      structure([
        slice(-20, [0, 0, -20, 10, 0, -20, 10, 5, -20]),
        slice(30, [-5, 2, 30, 40, 2, 30, 40, 12, 30]),
        slice(30, [100, -8, 30, 110, -8, 30, 110, 0, 30]),
      ])
    );
    expect(extent).toEqual({ superior_mm: 30, inferior_mm: -20, span_mm: 50, width_x_mm: 115, width_y_mm: 20 });
  });

  it('@links:SRS-044 @testing:T2 has no extent without contours or with polygons of fewer than 3 points', () => {
    expect(computeStructureExtent(structure([]))).toBeUndefined();
    expect(computeStructureExtent(structure([slice(5, [0, 0, 5, 3, 3, 5])]))).toBeUndefined();
  });

  it('@links:SRS-044 @testing:T2 ignores a polygon of fewer than 3 points beside a usable one', () => {
    const extent = computeStructureExtent(structure([slice(50, [0, 0, 50, 1, 1, 50]), slice(10, [0, 0, 10, 4, 0, 10, 4, 4, 10])]));
    expect(extent).toEqual({ superior_mm: 10, inferior_mm: 10, span_mm: 0, width_x_mm: 4, width_y_mm: 4 });
  });

  it('@links:SRS-044 @testing:T3 has a distance of zero for contours on one slice', () => {
    const extent = computeStructureExtent(structure([slice(7.5, [0, 0, 7.5, 6, 0, 7.5, 6, 2, 7.5])]));
    expect(extent?.span_mm).toBe(0);
    expect(extent?.superior_mm).toBe(7.5);
    expect(extent?.inferior_mm).toBe(7.5);
  });
});
