import { describe, expect, it } from 'vitest';
import type { ContourSlice, Volume } from '@contourlab/shared-types';
import { applySliceEdit, outlineTouchesSlice, sliceMaskAt, strokeOperation, type SliceRegion } from '../sliceEdit';
import { applyPlaneEdit } from '../planeEdit';
import { rasterizeContoursToMask } from '../sliceMask';
import type { InterpolationFrame } from '../InterpolationEngine';
import type { WorldPoint } from '../contourOverlayUtils';
import { worldToContinuousVoxel } from '../../rendering/threeDGeometry';

const makeVolume = (directionCosines: number[], origin: [number, number, number]): Volume => ({
  seriesUID: 'series-1',
  dimensions: [40, 40, 6],
  spacing: [1, 1, 1],
  origin,
  directionCosines,
  pixelData: new Float32Array(0),
  windowCenter: 40,
  windowWidth: 400,
});

const HFS = makeVolume([1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 0, 0]);
// Prone and feet-first grids: columns and rows run the other way, slices run towards the feet.
const HFP = makeVolume([-1, 0, 0, 0, -1, 0, 0, 0, 1], [39, 39, 0]);
const FFS = makeVolume([1, 0, 0, 0, 1, 0, 0, 0, -1], [0, 0, 5]);

function square(z: number, min = 10.5, max = 19.5): ContourSlice {
  return {
    referencedSOPInstanceUID: `sop-${z}`,
    slicePosition: z,
    isClosed: true,
    points: new Float32Array([min, min, z, max, min, z, max, max, z, min, max, z]),
  };
}

const target = (z: number) => ({ slicePosition: z, sopInstanceUID: `sop-${z}` });
const sweep = (path: Array<[number, number]>, radiusMm: number, z: number): SliceRegion => ({
  kind: 'sweep',
  path: path.map(([x, y]) => [x, y, z] as WorldPoint),
  radiusMm,
});
const at = (contours: ContourSlice[], z: number) => contours.filter((c) => c.slicePosition === z);
const area = (contours: ContourSlice[], volume: Volume) => rasterizeContoursToMask(contours, volume).reduce((sum, v) => sum + v, 0);
const filledAt = (contours: ContourSlice[], volume: Volume, x: number, y: number, z: number) => {
  const [i, j] = worldToContinuousVoxel([x, y, z], volume).map(Math.round);
  return rasterizeContoursToMask(at(contours, z), volume)[j * volume.dimensions[0] + i];
};
const samePoints = (a: ContourSlice[], b: ContourSlice[]) =>
  a.length === b.length && a.every((c, index) => c.points.length === b[index].points.length && c.points.every((v, k) => v === b[index].points[k]));

describe('Brush and Eraser strokes on an axial slice @links:SRS-058', () => {
  it('@testing:T1 a stroke starting inside and leaving the contour gives one contour covering both, and other slices are unchanged', () => {
    for (const volume of [HFS, HFP]) {
      const before = [square(2), square(3)];
      const after = applySliceEdit(before, target(2), volume, sweep([[15, 15], [27, 15]], 3, 2), 'add')!;

      expect(at(after, 2)).toHaveLength(1);
      expect(area(at(after, 2), volume)).toBeGreaterThan(area([square(2)], volume));
      expect(filledAt(after, volume, 27, 15, 2)).toBe(1);
      expect(filledAt(after, volume, 12, 12, 2)).toBe(1);
      expect(samePoints(at(after, 3), [square(3)])).toBe(true);
    }
  });

  it('@testing:T2 a stroke starting just outside with its circle touching pushes the edge in; one touching nothing adds a separate piece', () => {
    const contours = [square(2)];
    const mask = sliceMaskAt(contours, HFS, 2);
    const [w, h] = HFS.dimensions;

    expect(strokeOperation(mask, w, h, [21, 15], [3, 3], false)).toBe('subtract');
    expect(strokeOperation(mask, w, h, [15, 15], [3, 3], false)).toBe('add');
    expect(strokeOperation(mask, w, h, [32, 15], [3, 3], false)).toBe('add');

    const pushedIn = applySliceEdit(contours, target(2), HFS, sweep([[21, 12], [21, 18]], 3, 2), 'subtract')!;
    expect(filledAt(pushedIn, HFS, 19, 15, 2)).toBe(0);
    expect(filledAt(pushedIn, HFS, 12, 15, 2)).toBe(1);

    const piece = applySliceEdit(contours, target(2), HFS, sweep([[32, 15]], 3, 2), 'add')!;
    expect(at(piece, 2)).toHaveLength(2);
  });

  it('@testing:T3 the Eraser or Shift removes wherever it starts, and a cut leaves two pieces and a hole leaves a ring', () => {
    const [w, h] = HFS.dimensions;
    const mask = sliceMaskAt([square(2)], HFS, 2);
    expect(strokeOperation(mask, w, h, [15, 15], [3, 3], true)).toBe('subtract');

    const cut = applySliceEdit([square(2)], target(2), HFS, sweep([[15, 5], [15, 25]], 1.5, 2), 'subtract')!;
    expect(at(cut, 2)).toHaveLength(2);

    const ring = applySliceEdit([square(2)], target(2), HFS, sweep([[15, 15]], 2, 2), 'subtract')!;
    expect(at(ring, 2)).toHaveLength(2);
    expect(filledAt(ring, HFS, 15, 15, 2)).toBe(0);
    expect(filledAt(ring, HFS, 11, 11, 2)).toBe(1);
  });

  it('a stroke that changes nothing writes nothing', () => {
    expect(applySliceEdit([square(2)], target(2), HFS, sweep([[15, 15]], 2, 2), 'add')).toBeNull();
    expect(applySliceEdit([square(2)], target(2), HFS, sweep([[35, 35]], 2, 2), 'subtract')).toBeNull();
  });
});

describe('A drawn shape adds to the contours on the slice @links:SRS-008', () => {
  const outline = (min: number, max: number, z: number): WorldPoint[] => [
    [min, min, z], [max, min, z], [max, max, z], [min, max, z],
  ];

  it('@testing:T2 a shape across a contour gives one contour covering both; one apart from it touches nothing', () => {
    const merged = applySliceEdit([square(2)], target(2), HFS, { kind: 'outline', points: outline(16.5, 25.5, 2) }, 'add')!;
    expect(at(merged, 2)).toHaveLength(1);
    expect(filledAt(merged, HFS, 12, 12, 2)).toBe(1);
    expect(filledAt(merged, HFS, 24, 24, 2)).toBe(1);

    expect(outlineTouchesSlice([square(2)], HFS, 2, outline(16.5, 25.5, 2))).toBe(true);
    expect(outlineTouchesSlice([square(2)], HFS, 2, outline(25.5, 33.5, 2))).toBe(false);
  });

  it('@testing:T7 a shape drawn around a contour merges with it and leaves no hole', () => {
    const around = outline(5.5, 25.5, 2);
    expect(outlineTouchesSlice([square(2)], HFS, 2, around)).toBe(true);
    const merged = applySliceEdit([square(2)], target(2), HFS, { kind: 'outline', points: around }, 'add')!;
    expect(at(merged, 2)).toHaveLength(1);
    expect(filledAt(merged, HFS, 15, 15, 2)).toBe(1);
  });

  it('@testing:T5 a shape inside a ring\'s hole touches neither outline, so it is stored as drawn', () => {
    const ring = [square(2, 5.5, 30.5), square(2, 10.5, 25.5)];
    expect(outlineTouchesSlice(ring, HFS, 2, outline(14.5, 20.5, 2))).toBe(false);
  });
});

describe('Shift removes a drawn shape @links:SYS-004', () => {
  const outline = (min: number, max: number, z: number): WorldPoint[] => [
    [min, min, z], [max, min, z], [max, max, z], [min, max, z],
  ];

  it('@testing:T11 across an edge it trims only what it covers, around a whole contour it removes it, other slices unchanged', () => {
    const trimmed = applySliceEdit([square(2)], target(2), HFS, { kind: 'outline', points: outline(15.5, 25.5, 2) }, 'subtract')!;
    expect(filledAt(trimmed, HFS, 18, 18, 2)).toBe(0);
    expect(filledAt(trimmed, HFS, 12, 12, 2)).toBe(1);

    const removed = applySliceEdit([square(2), square(3)], target(2), HFS, { kind: 'outline', points: outline(5.5, 25.5, 2) }, 'subtract')!;
    expect(at(removed, 2)).toHaveLength(0);
    expect(samePoints(at(removed, 3), [square(3)])).toBe(true);
  });
});

describe('Brush strokes in the sagittal and coronal views', () => {
  const frames = (volume: Volume): InterpolationFrame[] =>
    Array.from({ length: 6 }, (_, k) => ({ sopInstanceUID: `sop-${k}`, sliceLocation: volume.origin[2] + volume.directionCosines[8] * k }));

  it('@links:SRS-050 @testing:T10 a swept sphere reaches the slices along the path with no gap, and leaves the rest point for point', () => {
    for (const volume of [HFS, FFS]) {
      const contours = [0, 1, 2, 3, 4, 5].map((z) => square(z));
      // Two path points far apart: the slices between them must be painted too.
      const path: WorldPoint[] = [[15, 22, 1], [15, 22, 4]];
      const result = applyPlaneEdit(contours, frames(volume), volume, 'SAGITTAL', 15, { kind: 'sweep', path, radiusMm: 0.9 }, 'add');

      for (const z of [1, 2, 3, 4]) expect(filledAt(result.contours, volume, 15, 22, z), `slice ${z}`).toBe(1);
      for (const z of [0, 5]) expect(filledAt(result.contours, volume, 15, 22, z)).toBe(0);
      expect(samePoints(at(result.contours, 0), [square(0)])).toBe(true);
      expect(samePoints(at(result.contours, 5), [square(5)])).toBe(true);
    }
  });
});
