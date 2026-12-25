import { describe, expect, it } from 'vitest';
import { layOutSlices, nearestSliceIndex } from './sliceGrid';

const mixed = (...runs: Array<[number, number]>) => {
  const positions = [0];
  for (const [count, gap] of runs) for (let i = 0; i < count; i += 1) positions.push(positions[positions.length - 1] + gap);
  return positions;
};

describe('layOutSlices @links:SRS-001', () => {
  it.each([
    ['2.5 mm then 5 mm', mixed([80, 2.5], [40, 5]), 161],
    ['5 mm with a 7 mm region', mixed([20, 5], [18, 7]), 227],
    ['a missing slice', mixed([50, 3], [1, 6], [48, 3]), 101],
  ])('puts every slice of %s on a plane at its own position @testing:T5', (_, positions, planes) => {
    const grid = layOutSlices(positions);
    expect(grid?.planes).toHaveLength(planes);
    positions.forEach((position, index) => {
      const own = grid!.planes.findIndex((plane) => Math.abs(plane - position) <= 0.1);
      expect(grid!.sliceOfPlane[own]).toBe(index);
    });
    // Between slices the nearest one is shown.
    grid!.planes.forEach((plane, k) => {
      const nearest = Math.min(...positions.map((position) => Math.abs(position - plane)));
      expect(Math.abs(positions[grid!.sliceOfPlane[k]] - plane)).toBeLessThanOrEqual(nearest + 0.1);
    });
  });

  it('adds no plane to an even series, also when positions are rounded or in descending order @testing:T5', () => {
    expect(layOutSlices([0, 3.01, 6, 9.02, 12])?.planes).toHaveLength(5);
    expect(layOutSlices([12, 9, 6, 3, 0])?.sliceOfPlane).toEqual([4, 3, 2, 1, 0]);
    expect(layOutSlices([-7.5])?.planes).toEqual([-7.5]);
  });

  it('bounds the number of planes, says how far a slice is off, and gives up on slices that cannot be told apart @testing:T5', () => {
    const odd = mixed([60, 2.137], [60, 5.291], [60, 3.719]);
    const grid = layOutSlices(odd)!;
    expect(grid.planes.length).toBeLessThanOrEqual(800);
    expect(new Set(grid.sliceOfPlane).size).toBe(odd.length);
    expect(grid.largestShift_mm).toBeLessThan(0.6);
    expect(layOutSlices([0, 0.02, 500])).toBeNull();
  });

  it('takes the lower of two slices that are equally near, also after rounding @testing:T5', () => {
    expect(nearestSliceIndex([5, 10], 7.5)).toBe(0);
    expect(nearestSliceIndex([10, 5], 7.500001)).toBe(1);
    expect(nearestSliceIndex([5, 10], 8)).toBe(1);
  });
});
