import { describe, expect, it } from 'vitest';
import type { ContourSlice, Volume } from '@contourlab/shared-types';
import { computeMarginContoursForStructure } from '../MarginContourEngine';
import { sliceMaskAt } from '../sliceEdit';

const SIZE = 48;

function grid(zs: number[], patch: Partial<Volume> = {}) {
  const volume: Volume = {
    seriesUID: 's', dimensions: [SIZE, SIZE, zs.length], spacing: [1, 1, zs.length > 1 ? Math.abs(zs[1] - zs[0]) : 1], origin: [0, 0, zs[0]],
    directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1], pixelData: new Float32Array(0), windowCenter: 0, windowWidth: 1, ...patch,
  };
  return { volume, frames: zs.map((z) => ({ sopInstanceUID: `sop-${z}`, sliceLocation: z })) };
}

const box = (z: number, from = 15.5, to = 31.5): ContourSlice => ({
  referencedSOPInstanceUID: `sop-${z}`, slicePosition: z, isClosed: true,
  points: new Float32Array([from, from, z, to, from, z, to, to, z, from, to, z]),
});

const range = (count: number, step: number) => Array.from({ length: count }, (_, i) => i * step);

/** The margin by its definition: every voxel centre against every voxel centre of the source, in 3D. */
function byDefinition(contours: ContourSlice[], zs: number[], volume: Volume, margin: number): Uint8Array[] {
  const source = zs.map((z) => sliceMaskAt(contours, volume, z));
  const reach = Math.abs(margin);
  const near = (t: number, x: number, y: number, wanted: number) => {
    for (let s = 0; s < zs.length; s += 1) {
      const dz = zs[s] - zs[t];
      if (Math.abs(dz) > reach) continue;
      for (let dy = -Math.floor(reach); dy <= reach; dy += 1) {
        for (let dx = -Math.floor(reach); dx <= reach; dx += 1) {
          if (dx * dx + dy * dy + dz * dz > reach * reach + 1e-6) continue;
          const inGrid = x + dx >= 0 && x + dx < SIZE && y + dy >= 0 && y + dy < SIZE;
          if ((inGrid ? source[s][(y + dy) * SIZE + x + dx] : 0) === wanted) return true;
        }
      }
    }
    return false;
  };
  return zs.map((_, t) => source[t].map((value, i) => {
    const x = i % SIZE;
    const y = Math.floor(i / SIZE);
    return Number(margin > 0 ? near(t, x, y, 1) : value === 1 && !near(t, x, y, 0));
  }));
}

describe('margin in all directions @links:SRS-014', () => {
  const evenly = range(12, 2.5);
  const changing = [0, 1, 2, 3, 4, 6, 8, 10, 13, 16, 21, 26];

  it.each([
    ['+5 mm on even slices', evenly, 5],
    ['+7.5 mm on even slices', evenly, 7.5],
    ['-5 mm on even slices', evenly, -5],
    ['+4 mm on changing spacing', changing, 4],
    ['-3 mm on changing spacing', changing, -3],
  ])('is the set of voxels within the margin in 3D: %s @testing:T13', (_, zs, margin) => {
    const { volume, frames } = grid(zs, zs === changing ? { spacing: [1, 1, 1], dimensions: [SIZE, SIZE, 27] } : {});
    // A ring that becomes a solid block, so there is a hole, a step and both ends.
    const contours = [...zs.slice(3, 6).flatMap((z) => [box(z, 8.5, 38.5), box(z, 18.5, 28.5)]), ...zs.slice(6, 9).map((z) => box(z))];
    const { contours: result } = computeMarginContoursForStructure(contours, frames, volume, margin);
    const expected = byDefinition(contours, zs, volume, margin);
    zs.forEach((z, t) => expect(sliceMaskAt(result, volume, z), `slice ${z}`).toEqual(expected[t]));
  });

  it('adds the slices above and below within the margin, each smaller than the last, on their own images @testing:T13', () => {
    const { volume, frames } = grid(evenly);
    const result = computeMarginContoursForStructure([box(10), box(12.5)], frames, volume, 6);
    expect(result.contours.map((c) => [c.slicePosition, c.referencedSOPInstanceUID])).toEqual(
      [5, 7.5, 10, 12.5, 15, 17.5].map((z) => [z, `sop-${z}`])
    );
    const width = (c: ContourSlice) => Math.max(...c.points.filter((_, i) => i % 3 === 0)) - Math.min(...c.points.filter((_, i) => i % 3 === 0));
    const widths = result.contours.map(width);
    expect(widths[2]).toBe(28);
    expect(widths[0]).toBeLessThan(widths[1]);
    expect(widths[1]).toBeLessThan(widths[2]);
    expect(result).toMatchObject({ slicesAdded: 4, slicesRemoved: 0, undrawnBetween: 0, cutAtImageEnd: false });
  });

  it('gives the same slices feet first @testing:T13', () => {
    const { volume } = grid(evenly);
    const reversed = [...evenly].reverse();
    const feet = grid(reversed, { origin: [0, 0, reversed[0]], directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, -1] });
    const contours = [box(10), box(12.5)];
    const positions = (r: { contours: ContourSlice[] }) => r.contours.map((c) => [c.slicePosition, c.points.length]);
    expect(positions(computeMarginContoursForStructure(contours, feet.frames, feet.volume, 6))).toEqual(
      positions(computeMarginContoursForStructure(contours, grid(evenly).frames, volume, 6))
    );
  });

  it('takes the end slices away when it shrinks, also at the end of the images @testing:T13', () => {
    const { volume, frames } = grid(evenly);
    const result = computeMarginContoursForStructure(evenly.slice(0, 6).map((z) => box(z)), frames, volume, -3);
    expect(result.contours.map((c) => c.slicePosition)).toEqual([2.5, 5, 7.5, 10]);
    expect(result.slicesRemoved).toBe(2);
  });

  it('says when the images end within the margin and when slices in between are not drawn @testing:T14', () => {
    const { volume, frames } = grid(evenly);
    const result = computeMarginContoursForStructure([box(0), box(7.5)], frames, volume, 5);
    expect(result).toMatchObject({ cutAtImageEnd: true, undrawnBetween: 2 });
    expect(computeMarginContoursForStructure([box(5)], frames, volume, 5).cutAtImageEnd).toBe(false);
    expect(computeMarginContoursForStructure([box(5)], frames, volume, 2)).toMatchObject({ slicesAdded: 0, cutAtImageEnd: false });
  });

  it('handles a large structure without a long wait', () => {
    const zs = range(60, 3);
    const size = 512;
    const { volume, frames } = grid(zs, { dimensions: [size, size, 60] });
    const start = performance.now();
    const { contours } = computeMarginContoursForStructure(zs.slice(5, 55).map((z) => box(z, 60, 440)), frames, volume, 10);
    expect(contours).toHaveLength(56);
    expect(performance.now() - start).toBeLessThan(20_000);
  }, 30_000);
});
