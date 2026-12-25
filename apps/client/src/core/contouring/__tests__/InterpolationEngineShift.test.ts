import { describe, expect, it } from 'vitest';
import type { ContourSlice, Volume } from '@contourlab/shared-types';
import { countUndrawnBetween, interpolateMissingContoursForFrames } from '../InterpolationEngine';
import { sliceMaskAt } from '../sliceEdit';

const SIZE = 96;
const positions = Array.from({ length: 9 }, (_, i) => i * 2.5);
const frames = positions.map((z) => ({ sopInstanceUID: `sop-${z}`, sliceLocation: z }));
const volume: Volume = {
  seriesUID: 's', dimensions: [SIZE, SIZE, 9], spacing: [1, 1, 2.5], origin: [0, 0, 0],
  directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1], pixelData: new Float32Array(0), windowCenter: 0, windowWidth: 1,
};

const outline = (z: number, coordinates: Array<[number, number]>): ContourSlice => ({
  referencedSOPInstanceUID: `sop-${z}`, slicePosition: z, isClosed: true,
  points: new Float32Array(coordinates.flatMap(([x, y]) => [x, y, z])),
});
const circle = (z: number, cx: number, cy: number, r: number) =>
  outline(z, Array.from({ length: 72 }, (_, i) => [cx + r * Math.cos((i * Math.PI) / 36), cy + r * Math.sin((i * Math.PI) / 36)]));
const box = (z: number, x0: number, x1: number, y0 = 20, y1 = 40) => outline(z, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);

function measure(contours: ContourSlice[], z: number) {
  const mask = sliceMaskAt(contours, volume, z);
  let area = 0;
  let x = 0;
  let y = 0;
  mask.forEach((value, i) => {
    if (!value) return;
    area += 1;
    x += i % SIZE;
    y += Math.floor(i / SIZE);
  });
  return { area, x: x / area, y: y / area };
}

describe('interpolation of a structure that runs at a slant @links:SRS-014', () => {
  it.each([[5, 5, 0], [5, 7, 3], [10, 15, 0], [8, -9, 9]])(
    'keeps the size of a circle of radius %d mm shifted by (%d, %d) mm, on the line between the two @testing:T15',
    (r, dx, dy) => {
      const drawn = [circle(0, 48.3, 48.3, r), circle(10, 48.3 + dx, 48.3 + dy, r)];
      const result = interpolateMissingContoursForFrames(drawn, frames, volume);
      for (const z of [2.5, 5, 7.5]) {
        const { area, x, y } = measure(result, z);
        expect(area / (Math.PI * r * r), `area at ${z}`).toBeGreaterThan(0.92);
        expect(area / (Math.PI * r * r), `area at ${z}`).toBeLessThan(1.08);
        expect(Math.abs(x - (48.3 + (dx * z) / 10))).toBeLessThan(0.8);
        expect(Math.abs(y - (48.3 + (dy * z) / 10))).toBeLessThan(0.8);
      }
    }
  );

  it('follows two pieces that both run the same way @testing:T15', () => {
    const drawn = [0, 10].flatMap((z) => [circle(z, 25.3 + z * 0.8, 48.3, 6), circle(z, 60.3 + z * 0.8, 48.3, 6)]);
    const { area } = measure(interpolateMissingContoursForFrames(drawn, frames, volume), 5);
    expect(area / (2 * Math.PI * 36)).toBeGreaterThan(0.92);
  });

  it('leaves a piece in place when another one ends @testing:T15', () => {
    const drawn = [box(0, 10, 30), box(0, 60, 80), box(10, 10, 30)];
    const result = interpolateMissingContoursForFrames(drawn, frames, volume);
    const alone = measure([box(10, 10, 30)], 10);
    const mask = sliceMaskAt(result, volume, 7.5);
    const left = mask.reduce((sum, value, i) => sum + (i % SIZE < 45 ? value : 0), 0);
    expect(left).toBe(alone.area);
  });

  it('leaves a hole in place when the outline grows to one side @testing:T15', () => {
    const drawn = [box(0, 10, 40, 10, 50), box(0, 18, 24, 27, 33), box(10, 10, 70, 10, 50), box(10, 18, 24, 27, 33)];
    const mask = sliceMaskAt(interpolateMissingContoursForFrames(drawn, frames, volume), volume, 5);
    expect(mask[30 * SIZE + 21]).toBe(0);
    expect(mask[30 * SIZE + 14]).toBe(1);
  });

  it('does not join outlines that do not overlap: they may be two different pieces @testing:T16', () => {
    const drawn = [circle(0, 20.3, 48.3, 6), circle(10, 60.3, 48.3, 6)];
    expect(measure(interpolateMissingContoursForFrames(drawn, frames, volume), 5).area).toBe(0);
  });

  it('counts the slices between drawn ones that have no contour @testing:T16', () => {
    expect(countUndrawnBetween([circle(2.5, 48, 48, 6), circle(12.5, 48, 48, 6)], frames, volume)).toBe(3);
    expect(countUndrawnBetween([circle(2.5, 48, 48, 6)], frames, volume)).toBe(0);
    expect(countUndrawnBetween([], frames, volume)).toBe(0);
  });
});
