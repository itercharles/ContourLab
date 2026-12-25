import { describe, expect, it } from 'vitest';
import type { ContourSlice, Volume } from '@contourlab/shared-types';
import { computeBooleanContoursForStructure, type BooleanOperation } from '../BooleanContourEngine';
import { applyPlaneEdit } from '../planeEdit';
import { applySliceEdit, sliceMaskAt, type SliceOperation } from '../sliceEdit';
import { rasterizeContoursToMask } from '../sliceMask';
import { groupPieces } from '../slicePieces';

const SIZE = 128;
const volume: Volume = {
  seriesUID: 's', dimensions: [SIZE, SIZE, 4], spacing: [1, 1, 3], origin: [0, 0, 0],
  directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1], pixelData: new Float32Array(0), windowCenter: 0, windowWidth: 1,
};
const frames = [0, 3, 6, 9].map((z) => ({ sopInstanceUID: `sop-${z}`, sliceLocation: z }));

const circle = (z: number, cx: number, cy: number, r: number): ContourSlice => ({
  referencedSOPInstanceUID: `sop-${z}`, slicePosition: z, isClosed: true,
  points: new Float32Array(Array.from({ length: 72 }, (_, i) => [cx + r * Math.cos((i * Math.PI) / 36), cy + r * Math.sin((i * Math.PI) / 36), z]).flat()),
});

/** Too thin to fill a pixel. */
const nerve = circle(3, 40.5, 40.5, 0.6);
const ring = [circle(3, 40, 40, 20.3), circle(3, 40, 40, 19.6)];
const node = circle(3, 100, 100, 8);
const combine = (source: ContourSlice[], target: ContourSlice[], operation: BooleanOperation) =>
  computeBooleanContoursForStructure(source, target, frames, volume, operation);
const brush = (contours: ContourSlice[], x: number, y: number, radiusMm: number, operation: SliceOperation) =>
  applySliceEdit(contours, { slicePosition: 3, sopInstanceUID: 'sop-3' }, volume, { kind: 'sweep', path: [[x, y, 3]], radiusMm }, operation);

describe('pieces an edit does not reach keep the outlines they were drawn with', () => {
  it('groups an outline with its hole, and leaves pieces that lie apart alone @links:SRS-058 @testing:T7', () => {
    expect(groupPieces([ring[0], node, ring[1]], volume)).toEqual([[node], ring]);
  });

  describe('boolean operations @links:SRS-014 @testing:T17', () => {
    it.each(['union', 'subtract'] as const)('%s with a structure on another slice leaves the source as drawn', (operation) => {
      const result = combine([nerve, ...ring, node], [circle(6, 60, 60, 10)], operation);
      expect(result.filter((contour) => contour.slicePosition === 3)).toEqual(expect.arrayContaining([nerve, ...ring, node]));
      expect(result).toHaveLength(operation === 'union' ? 5 : 4);
    });

    it('leaves pieces as drawn on a slice where another piece is cut', () => {
      const result = combine([...ring, node], [circle(3, 106, 100, 5)], 'subtract');
      expect(result).toEqual(expect.arrayContaining(ring));
      expect(result).toHaveLength(3);
      expect(result).not.toContainEqual(node);
      expect(sliceMaskAt(result, volume, 3)[100 * SIZE + 106]).toBe(0);
    });

    it('takes over pieces of the target that lie apart from the source', () => {
      const result = combine([node], [...ring, circle(3, 106, 100, 5)], 'union');
      expect(result).toEqual(expect.arrayContaining(ring));
      expect(result).toHaveLength(3);
    });

    it('takes a piece thinner than a pixel away when it is covered, and keeps it when it is not', () => {
      const over = circle(3, 40, 40, 5);
      expect(combine([nerve, node], [over], 'subtract')).toEqual([node]);
      expect(combine([nerve, node], [over], 'intersect')).toEqual([nerve]);
    });

    it('leaves a ring as drawn when what is subtracted lies in its hole', () => {
      expect(combine(ring, [circle(3, 40, 40, 10)], 'subtract')).toEqual(ring);
    });
  });

  describe('brush and eraser @links:SRS-058 @testing:T7', () => {
    it.each(['add', 'subtract'] as const)('%s on one piece leaves the others as drawn', (operation) => {
      const result = brush([nerve, ...ring, node], 107, 100, 3, operation);
      expect(result).toEqual(expect.arrayContaining([nerve, ...ring]));
      expect(result).toHaveLength(4);
      expect(result).not.toContainEqual(node);
    });

    it('erases a piece thinner than a pixel', () => {
      expect(brush([nerve, node], 40.5, 40.5, 3, 'subtract')).toEqual([node]);
      expect(brush([nerve], 40.5, 40.5, 3, 'subtract')).toEqual([]);
    });

    it('returns nothing when it reaches nothing', () => {
      expect(brush([nerve, ...ring, node], 80, 20, 3, 'subtract')).toBeNull();
    });

    it('joins a piece that a new area touches', () => {
      const result = brush([node, circle(3, 40, 40, 5)], 110, 100, 3, 'add');
      expect(result).toHaveLength(2);
      expect(result).toContainEqual(circle(3, 40, 40, 5));
    });
  });

  it('a sagittal or coronal edit leaves the pieces it does not reach as drawn @links:SRS-050 @testing:T11', () => {
    const contours = [3, 6].flatMap((z) => [circle(z, 40.5, 40.5, 0.6), circle(z, 100, 100, 8)]);
    const result = applyPlaneEdit(
      contours, frames, volume, 'SAGITTAL', 107, { kind: 'sphere', center: [107, 100, 3], radiusMm: 3.5 }, 'add'
    );
    expect(result.changedSlices).toBe(3);
    expect(result.contours).toEqual(expect.arrayContaining([contours[0], contours[2]]));
    expect(result.contours).not.toContainEqual(contours[1]);
  });

  it('fills exactly the pixels whose centre lies inside an odd number of outlines @links:SRS-014 @testing:T17', () => {
    const small: Volume = { ...volume, dimensions: [40, 40, 1] };
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let round = 0; round < 300; round += 1) {
      // Every other round on half pixels, so that corners and edges fall on pixel centres; partly off the image.
      const place = () => (round % 2 ? Math.round(random() * 112 - 16) / 2 : random() * 56 - 8);
      const polygons = [5, 8].map((count) => Array.from({ length: count }, () => [Math.fround(place()), Math.fround(place())]));
      const contours = polygons.map((polygon) => ({
        referencedSOPInstanceUID: '', slicePosition: 0, isClosed: true, points: new Float32Array(polygon.flatMap(([x, y]) => [x, y, 0])),
      }));
      const expected = new Uint8Array(40 * 40).map((_, pixel) => {
        const x = pixel % 40;
        const y = Math.floor(pixel / 40);
        return polygons.flatMap((polygon) => polygon.filter(([xi, yi], index) => {
          const [xj, yj] = polygon[(index + polygon.length - 1) % polygon.length];
          return yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
        })).length % 2;
      });
      expect(rasterizeContoursToMask(contours, small)).toEqual(expected);
    }
  });
});
