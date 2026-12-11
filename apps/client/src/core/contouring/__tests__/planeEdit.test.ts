import { describe, expect, it } from 'vitest';
import type { ContourSlice, Volume } from '@contourlab/shared-types';
import { buildPlaneSection } from '../contourMaskReslice';
import {
  applyPlaneEdit,
  outlineIsValid,
  traceSectionOutlines,
  type PlaneRegion,
} from '../planeEdit';
import type { InterpolationFrame } from '../InterpolationEngine';
import type { WorldPoint } from '../contourOverlayUtils';
import { worldToContinuousVoxel } from '../../rendering/threeDGeometry';

const makeVolume = (directionCosines: number[], origin: [number, number, number]): Volume => ({
  seriesUID: 'series-1',
  dimensions: [12, 12, 8],
  spacing: [1, 1, 1],
  origin,
  directionCosines,
  pixelData: new Float32Array(0),
  windowCenter: 40,
  windowWidth: 400,
});

const volume = makeVolume([1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 0, 0]);
const frames: InterpolationFrame[] = Array.from({ length: 8 }, (_, z) => ({
  sopInstanceUID: `sop-${z}`,
  sliceLocation: z,
}));

function square(z: number, min = 2.5, max = 8.5): ContourSlice {
  return {
    referencedSOPInstanceUID: `sop-${z}`,
    slicePosition: z,
    isClosed: true,
    points: new Float32Array([min, min, z, max, min, z, max, max, z, min, max, z]),
  };
}

// A square on every slice with a hole through slices 3 and 4, so the hole is enclosed on the plane.
const ringStack = (): ContourSlice[] =>
  [0, 1, 2, 3, 4, 5, 6, 7].flatMap((z) =>
    z === 3 || z === 4 ? [square(z), square(z, 4.5, 6.5)] : [square(z)]
  );

const slices = (zs: number[], make = square) => zs.map((z) => make(z));
const at = (contours: ContourSlice[], z: number) => contours.filter((c) => c.slicePosition === z);
const same = (a: ContourSlice[], b: ContourSlice[]) =>
  a.length === b.length && a.every((c, i) => c.points.length === b[i].points.length && c.points.every((v, k) => v === b[i].points[k]));

function shown(contours: ContourSlice[], vol: Volume, orientation: 'SAGITTAL' | 'CORONAL', plane: number, h: number, v: number) {
  const section = buildPlaneSection(vol, contours, orientation, plane)!;
  return section.mask[v * section.horizontalSize + h];
}

describe('applyPlaneEdit @links:SRS-050', () => {
  it('adds the disc where a sphere cuts each slice it reaches and no other @testing:T1', () => {
    const before = slices([0, 1, 2, 3, 4, 5, 6, 7]);
    const result = applyPlaneEdit(before, frames, volume, 'SAGITTAL', 10, { kind: 'sphere', center: [10, 10, 3], radiusMm: 1.6 }, 'add');
    expect(result.reachedSlices).toBe(3);
    expect(result.changedSlices).toBe(3);
    for (const z of [2, 3, 4]) expect(at(result.contours, z)).toHaveLength(2);
    for (const z of [0, 1, 5, 6, 7]) expect(same(at(result.contours, z), at(before, z))).toBe(true);
    const disc = at(result.contours, 3).find((c) => c.points[0] > 8.4)!;
    expect(disc.points.length / 3).toBeGreaterThanOrEqual(4);
  });

  it('adds a one-voxel strip on the layer nearest the plane for an outline @testing:T2', () => {
    const outline: WorldPoint[] = [[10, 9.5, 2.5], [10, 11.5, 2.5], [10, 11.5, 4.5], [10, 9.5, 4.5]];
    const result = applyPlaneEdit(slices([0, 1, 2, 3, 4, 5, 6, 7]), frames, volume, 'SAGITTAL', 10.3, { kind: 'outline', points: outline }, 'add');
    expect(result.changedSlices).toBe(2);
    for (const z of [3, 4]) {
      const strip = at(result.contours, z).find((c) => c.points[0] > 9)!;
      const xs = Array.from(strip.points).filter((_, i) => i % 3 === 0);
      const ys = Array.from(strip.points).filter((_, i) => i % 3 === 1);
      expect([Math.min(...xs), Math.max(...xs)]).toEqual([9.5, 10.5]);
      expect([Math.min(...ys), Math.max(...ys)]).toEqual([9.5, 11.5]);
    }
  });

  it('keeps the ring and its hole as separate contours when a sphere removes a corner @testing:T3', () => {
    const before = ringStack();
    const result = applyPlaneEdit(before, frames, volume, 'CORONAL', 3, { kind: 'sphere', center: [3, 3, 3], radiusMm: 0.6 }, 'subtract');
    const onSlice = at(result.contours, 3);
    expect(onSlice).toHaveLength(2);
    expect(result.changedSlices).toBe(1);
  });

  it.each([
    ['HFS', [1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 0, 0]],
    ['HFP', [-1, 0, 0, 0, -1, 0, 0, 0, 1], [11, 11, 0]],
    ['FFS', [1, 0, 0, 0, 1, 0, 0, 0, -1], [0, 0, 7]],
    ['FFP', [-1, 0, 0, 0, -1, 0, 0, 0, -1], [11, 11, 7]],
  ] as Array<[string, number[], [number, number, number]]>)('gives the same patient region in %s @testing:T4', (_name, cosines, origin) => {
    const vol = makeVolume(cosines, origin);
    const zOf = (k: number) => origin[2] + (cosines[8] as number) * k;
    const fr = Array.from({ length: 8 }, (_, k) => ({ sopInstanceUID: `sop-${k}`, sliceLocation: zOf(k) }));
    const centre: WorldPoint = [origin[0] + cosines[0] * 7, origin[1] + cosines[4] * 6, zOf(4)];
    const result = applyPlaneEdit([], fr, vol, 'SAGITTAL', centre[0], { kind: 'sphere', center: centre, radiusMm: 0.9 }, 'add');
    expect(result.changedSlices).toBe(1);
    const written = result.contours[0];
    expect(written.slicePosition).toBe(centre[2]);
    const [i, j] = worldToContinuousVoxel(centre, vol);
    expect([i, j]).toEqual([7, 6]);
    expect(shown(result.contours, vol, 'SAGITTAL', centre[0], 6, 4)).toBe(1);
  });

  it('changes nothing and says nothing was reached when the region misses every slice @testing:T5', () => {
    const before = slices([0, 1, 2]);
    const result = applyPlaneEdit(before, frames, volume, 'SAGITTAL', 5, { kind: 'sphere', center: [5, 5, 40], radiusMm: 2 }, 'add');
    expect(result.reachedSlices).toBe(0);
    expect(result.contours).toBe(before);
  });

  it.each([5, 5.4])('shows the removed region on the same plane afterwards, plane at %s @testing:T6', (plane) => {
    const unaligned = (z: number) => square(z, 2.3, 8.7);
    const before = slices([0, 1, 2, 3, 4, 5, 6, 7], unaligned);
    expect(shown(before, volume, 'SAGITTAL', plane, 5, 3)).toBe(1);
    const result = applyPlaneEdit(before, frames, volume, 'SAGITTAL', plane, { kind: 'sphere', center: [plane, 5, 3], radiusMm: 0.9 }, 'subtract');
    expect(shown(result.contours, volume, 'SAGITTAL', plane, 5, 3)).toBe(0);
    expect(shown(result.contours, volume, 'SAGITTAL', plane, 4, 3)).toBe(1);
    expect(shown(result.contours, volume, 'SAGITTAL', plane, 5, 2)).toBe(1);
  });

  it('starts from what the view shows on a row with no contour of its own @testing:T7', () => {
    const before = slices([0, 2, 4, 6]);
    expect(shown(before, volume, 'SAGITTAL', 5, 5, 3)).toBe(1);
    const result = applyPlaneEdit(before, frames, volume, 'SAGITTAL', 5, { kind: 'sphere', center: [5, 5, 3], radiusMm: 0.9 }, 'subtract');
    expect(at(result.contours, 3).length).toBeGreaterThan(0);
    expect(shown(result.contours, volume, 'SAGITTAL', 5, 5, 3)).toBe(0);
    expect(shown(result.contours, volume, 'SAGITTAL', 5, 4, 3)).toBe(1);
  });

  it('leaves the stored contours of slices it does not reach point for point @testing:T8', () => {
    const before = slices([0, 4]);
    const result = applyPlaneEdit(before, frames, volume, 'SAGITTAL', 5, { kind: 'sphere', center: [10, 10, 1], radiusMm: 0.6 }, 'add');
    expect(result.changedSlices).toBe(1);
    for (const z of [0, 4]) expect(same(at(result.contours, z), at(before, z))).toBe(true);
    expect(at(result.contours, 2)).toHaveLength(0);
    expect(at(result.contours, 3)).toHaveLength(0);
    expect(at(result.contours, 1).length).toBeGreaterThan(0);
  });

  it('shows a hole where a contour lies inside another @testing:T9', () => {
    const nested = ringStack();
    expect(shown(nested, volume, 'SAGITTAL', 5, 5, 3)).toBe(0);
    expect(shown(nested, volume, 'SAGITTAL', 5, 3, 3)).toBe(1);
  });
});

describe('traceSectionOutlines and the change region @links:SRS-052', () => {
  const dense = slices([0, 1, 2, 3, 4, 5, 6, 7]);

  it('shows each outline, outer boundary and hole, as vertices @testing:T1', () => {
    expect(traceSectionOutlines(volume, dense, 'SAGITTAL', 5)).toEqual([
      expect.objectContaining({ isHole: false, points: expect.any(Array) }),
    ]);
    const outline = traceSectionOutlines(volume, dense, 'SAGITTAL', 5)[0];
    expect(outline.points).toHaveLength(4);

    const ring = traceSectionOutlines(volume, ringStack(), 'SAGITTAL', 5);
    expect(ring.map((o) => o.isHole).sort()).toEqual([false, true]);
  });

  it('changes only the area between the old and the edited outline @testing:T2', () => {
    const outline = traceSectionOutlines(volume, dense, 'SAGITTAL', 5)[0];
    const moved = outline.points.map((p) => [...p] as WorldPoint);
    const corner = moved.findIndex((p) => p[1] > 8 && p[2] > 7);
    moved[corner] = [moved[corner][0], moved[corner][1] + 1, moved[corner][2]];
    const region: PlaneRegion = { kind: 'change', before: outline.points, after: moved, isHole: false };
    const result = applyPlaneEdit(dense, frames, volume, 'SAGITTAL', 5, region, 'add');
    expect(result.changedSlices).toBe(4);
    for (const z of [0, 1, 2, 3]) expect(same(at(result.contours, z), at(dense, z))).toBe(true);
  });

  it('writes nothing for an outline left as it was @testing:T4', () => {
    const outline = traceSectionOutlines(volume, dense, 'SAGITTAL', 5)[0];
    const result = applyPlaneEdit(dense, frames, volume, 'SAGITTAL', 5, { kind: 'change', before: outline.points, after: outline.points, isHole: false }, 'add');
    expect(result.changedSlices).toBe(0);
    expect(result.contours).toBe(dense);
  });

  it('leaves the hole as it was when the outer boundary is moved @testing:T5', () => {
    const ring = ringStack();
    const before = traceSectionOutlines(volume, ring, 'SAGITTAL', 5);
    const outer = before.find((o) => !o.isHole)!;
    const hole = before.find((o) => o.isHole)!;
    const moved = outer.points.map((p) => [p[0], p[1] + 1, p[2]] as WorldPoint);
    const result = applyPlaneEdit(ring, frames, volume, 'SAGITTAL', 5, { kind: 'change', before: outer.points, after: moved, isHole: false }, 'add');
    const after = traceSectionOutlines(volume, result.contours, 'SAGITTAL', 5);
    const holeAfter = after.find((o) => o.isHole)!;
    expect(holeAfter.points).toEqual(hole.points);
  });

  it('refuses an outline that crosses itself or another outline @testing:T6', () => {
    const own: WorldPoint[] = [[5, 2, 2], [5, 6, 2], [5, 2, 6], [5, 6, 6]];
    expect(outlineIsValid(volume, 'SAGITTAL', own, [])).toBe(false);
    const fine: WorldPoint[] = [[5, 2, 2], [5, 6, 2], [5, 6, 6], [5, 2, 6]];
    expect(outlineIsValid(volume, 'SAGITTAL', fine, [])).toBe(true);
    const other: WorldPoint[] = [[5, 4, 4], [5, 9, 4], [5, 9, 9], [5, 4, 9]];
    expect(outlineIsValid(volume, 'SAGITTAL', fine, [other])).toBe(false);
  });
});
