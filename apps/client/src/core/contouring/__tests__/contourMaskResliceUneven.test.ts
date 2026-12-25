import { describe, expect, it } from 'vitest';
import type { ContourSlice, Volume } from '@contourlab/shared-types';
import { buildPlaneSection } from '../contourMaskReslice';
import { applyPlaneEdit } from '../planeEdit';

const square = (z: number, from = 2, to = 8): ContourSlice => ({
  referencedSOPInstanceUID: `sop-${z}`, slicePosition: z, isClosed: true,
  points: new Float32Array([from, from, z, to, from, z, to, to, z, from, to, z]),
});

// Slices at 0, 1, 2 and then 4, 6 on planes of 1 mm: rows 3 and 5 show the slice below again.
const shown = [0, 1, 2, 2, 4, 4, 6];
const headFirst: Volume = {
  seriesUID: 's', dimensions: [12, 12, 7], spacing: [1, 1, 1], origin: [0, 0, 0],
  directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1], pixelData: new Float32Array(0), windowCenter: 0, windowWidth: 1,
  planeSlicePositions: shown,
};
const feetFirst: Volume = {
  ...headFirst, origin: [0, 0, 6], directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, -1], planeSlicePositions: [...shown].reverse(),
};

/** The image slices whose rows the section of these contours fills. */
function filled(volume: Volume, contours: ContourSlice[]): number[] {
  const { mask, horizontalSize, verticalSize } = buildPlaneSection(volume, contours, 'SAGITTAL', 5)!;
  return Array.from({ length: verticalSize }, (_, k) => k)
    .filter((k) => mask[k * horizontalSize + 5] === 1)
    .map((k) => volume.planeSlicePositions![k])
    .sort((a, b) => a - b);
}

describe.each([['head first', headFirst], ['feet first', feetFirst]])(
  'sagittal and coronal sections of an uneven series, %s @links:SRS-012',
  (_, volume) => {
    it.each([[[0]], [[2]], [[4]], [[6]], [[2, 4]]])('shows contours on slice(s) %j on the rows of their own image @testing:T7', (drawn) => {
      const rows = shown.filter((slice) => drawn.includes(slice));
      expect(filled(volume, drawn.map((z) => square(z)))).toEqual(rows);
    });

    it('draws each row from the contour of the image it shows @testing:T7', () => {
      const contours = [square(2, 2, 8), square(4, 9, 11), square(6, 2, 8)];
      expect(filled(volume, contours)).toEqual([2, 2, 6]);
    });

    it('edits a slice from its own contour @testing:T7', () => {
      const frames = [0, 1, 2, 4, 6].map((z) => ({ sliceLocation: z, sopInstanceUID: `sop-${z}` }));
      const contours = [square(2), square(4)];
      const result = applyPlaneEdit(contours, frames, volume, 'SAGITTAL', 5, { kind: 'sphere', center: [9, 5, 4], radiusMm: 1 }, 'add');
      expect(result.changedSlices).toBe(1);
      expect(result.contours[0]).toBe(contours[0]);
      expect(result.contours.map((contour) => contour.slicePosition)).toEqual([2, 4]);
    });
  }
);
