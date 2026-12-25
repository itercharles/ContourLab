import { describe, expect, it } from 'vitest';
import type { ContourSlice, Volume } from '@contourlab/shared-types';
import { computeBooleanContoursForStructure, type BooleanOperation } from '../BooleanContourEngine';
import { clipOutlines, type ClipOperation, type Point } from '../sliceOutlineClip';
import { applySliceEdit, distanceSquaredToSegment, outlineTouchesSlice, type SliceOperation } from '../sliceEdit';

const volume: Volume = {
  seriesUID: 's', dimensions: [128, 128, 3], spacing: [1, 1, 3], origin: [0, 0, 0],
  directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1], pixelData: new Float32Array(0), windowCenter: 0, windowWidth: 1,
};
const prone: Volume = { ...volume, origin: [127, 127, 0], directionCosines: [-1, 0, 0, 0, -1, 0, 0, 0, 1] };
const frames = [{ sopInstanceUID: 'sop', sliceLocation: 3 }];

const circle = (cx: number, cy: number, r: number): ContourSlice => ({
  referencedSOPInstanceUID: 'sop', slicePosition: 3, isClosed: true,
  points: new Float32Array(Array.from({ length: 144 }, (_, i) => [cx + r * Math.cos((i * Math.PI) / 72), cy + r * Math.sin((i * Math.PI) / 72), 3]).flat()),
});
const outlineArea = ({ points }: ContourSlice) => {
  let total = 0;
  for (let i = 0; i < points.length; i += 3) {
    const n = (i + 3) % points.length;
    total += points[i] * points[n + 1] - points[n] * points[i + 1];
  }
  return Math.abs(total / 2);
};
/** Area of outlines that do not lie in each other. */
const area = (contours: ContourSlice[]) => contours.reduce((sum, contour) => sum + outlineArea(contour), 0);
const combine = (source: ContourSlice[], target: ContourSlice[], operation: BooleanOperation, on = volume) =>
  computeBooleanContoursForStructure(source, target, frames, on, operation);
const stroke = (contours: ContourSlice[], path: Point[], radiusMm: number, operation: SliceOperation, on = volume) =>
  applySliceEdit(contours, { slicePosition: 3, sopInstanceUID: 'sop' }, on, { kind: 'sweep', path: path.map(([x, y]) => [x, y, 3]), radiusMm }, operation);

/** Area two circles have in common. */
const lens = (d: number, r: number, s: number) =>
  r * r * Math.acos((d * d + r * r - s * s) / (2 * d * r)) + s * s * Math.acos((d * d + s * s - r * r) / (2 * d * s)) -
  0.5 * Math.sqrt((-d + r + s) * (d + r - s) * (d - r + s) * (d + r + s));

describe('operations on outlines', () => {
  it('fill exactly the points the definition gives, for random and for coinciding outlines @links:SRS-014 @testing:T18', () => {
    let seed = 11;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const isInside = (outlines: Point[][], x: number, y: number) =>
      outlines.flatMap((outline) => outline.filter(([xi, yi], index) => {
        const [xj, yj] = outline[(index + outline.length - 1) % outline.length];
        return yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
      })).length % 2 === 1;

    const distance = (outlines: Point[][], x: number, y: number) =>
      Math.min(...outlines.flatMap((outline) => outline.map((start, index) => Math.sqrt(distanceSquaredToSegment([x, y], start, outline[(index + 1) % outline.length])))));

    for (let round = 0; round < 600; round += 1) {
      // Whole numbers make edges and corners coincide; one round in three has free positions.
      const place = () => (round % 3 === 0 ? Math.round(random() * 12 * 4096) / 4096 : Math.round(random() * (round % 3 === 1 ? 5 : 12)));
      const outlines = (count: number) => Array.from({ length: count }, () => Array.from({ length: 3 + Math.floor(random() * 7) }, (): Point => [place(), place()]));
      const a = outlines(1 + (round % 2));
      const b = outlines(2);
      for (const operation of ['union', 'intersect', 'subtract'] as ClipOperation[]) {
        const { keptSource, keptOther, loops } = clipOutlines(a, b, operation);
        const result = [...keptSource.map((k) => a[k]), ...keptOther.map((k) => b[k]), ...loops];
        for (let y = 0.0137; y < 12; y += 0.531) {
          for (let x = 0.0211; x < 12; x += 0.537) {
            const inA = isInside(a, x, y);
            const inB = isInside(b, x, y);
            const expected = operation === 'union' ? inA || inB : operation === 'intersect' ? inA && inB : inA && !inB;
            // Corners are rounded to 1/4096 voxel, so nothing is asked right at an outline.
            if (isInside(result, x, y) !== expected && distance([...a, ...b], x, y) > 0.001) throw new Error(`round ${round} ${operation} at ${x}, ${y}`);
          }
        }
      }
    }
  });

  it('a sharp tip whose end is one step wide stays @links:SRS-014 @testing:T18', () => {
    const step = 1 / 4096;
    // Crossing edges give the tip two new corners, one step apart.
    const wedge: Point[] = [[0, 0], [10, 1], [10, 0]];
    const { loops } = clipOutlines([wedge], [[[10 * step, -1], [20, -1], [20, 2], [10 * step, 2]]], 'intersect');
    expect(loops).toHaveLength(1);
    expect(Math.min(...loops[0].map(([x]) => x))).toBeLessThan(0.01);
    expect(Math.max(...loops[0].map(([, y]) => y))).toBe(1);
  });

  it('two pieces that touch at a corner stay separate', () => {
    const { loops } = clipOutlines([[[0, 0], [4, 0], [4, 4], [0, 4]]], [[[0, 0], [2, 0], [2, 2], [0, 2]], [[2, 2], [4, 2], [4, 4], [2, 4]]], 'subtract');
    expect(loops).toHaveLength(2);
    expect(loops.every((loop) => loop.length === 4)).toBe(true);
  });
});

describe('boolean operations keep the size of small and thin shapes @links:SRS-014 @testing:T18', () => {
  it.each([['HFS', volume], ['HFP', prone]] as const)('gives the exact areas for two circles (%s)', (_, on) => {
    const a = [circle(50.3, 50.2, 2)];
    const b = [circle(52.3, 50.2, 1.5)];
    const common = lens(2, 2, 1.5);
    const [whole, small] = [Math.PI * 4, Math.PI * 2.25];
    for (const [operation, expected] of [['union', whole + small - common], ['intersect', common], ['subtract', whole - common]] as const) {
      const result = combine(a, b, operation, on);
      expect(result).toHaveLength(1);
      expect(Math.abs(area(result) / expected - 1)).toBeLessThan(0.01);
    }
  });

  it('a ring 1 mm wide that is cut stays one piece', () => {
    const ring = [circle(50.3, 50.2, 20), circle(50.3, 50.2, 19)];
    const cut = combine(ring, [circle(70.3, 50.2, 2)], 'subtract');
    expect(cut).toHaveLength(1);
    expect(area(cut)).toBeGreaterThan(Math.PI * (400 - 361) - 4.5);
    expect(area(cut)).toBeLessThan(Math.PI * (400 - 361) - 3.5);
  });

  it('outlines that nearly coincide leave no shreds, and a copy leaves nothing', () => {
    expect(combine([circle(50.3, 50.2, 20)], [circle(50.3, 50.2, 20)], 'subtract')).toEqual([]);
    expect(combine([circle(50.3, 50.2, 20)], [circle(50.32, 50.21, 20)], 'subtract')).toEqual([]);
    expect(combine([circle(50.3, 50.2, 20)], [circle(50.32, 50.21, 20)], 'union')).toHaveLength(1);
  });
});

describe('strokes keep the size of small and thin shapes @links:SRS-058 @testing:T8', () => {
  it.each([0.5, 1, 5, 25])('a click paints a circle of the brush size (radius %s mm)', (radius) => {
    const painted = stroke([], [[60.4, 60.7]], radius, 'add')!;
    expect(painted).toHaveLength(1);
    expect(Math.abs(area(painted) / (Math.PI * radius * radius) - 1)).toBeLessThan(0.01);
  });

  it('a drag paints the area it sweeps', () => {
    const painted = stroke([], [[30, 30], [50, 30], [50, 60]], 3, 'add')!;
    // Two bands, the half circles at the ends, a quarter circle outside the corner, less the shared square.
    expect(Math.abs(area(painted) / (6 * 50 + Math.PI * 9 * 1.25 - 9) - 1)).toBeLessThan(0.005);
  });

  it('a stroke changes only where it passes: the other points of the outline stay', () => {
    const before = circle(50.3, 50.2, 20);
    const after = stroke([before], [[70.3, 50.2]], 2, 'subtract')!;
    expect(after).toHaveLength(1);
    const points = Array.from({ length: after[0].points.length / 3 }, (_, i) => [after[0].points[i * 3], after[0].points[i * 3 + 1]]);
    for (let i = 0; i < before.points.length; i += 3) {
      const [x, y] = [before.points[i], before.points[i + 1]];
      if (Math.hypot(x - 70.3, y - 50.2) > 2.1) expect(Math.min(...points.map(([px, py]) => Math.hypot(px - x, py - y)))).toBeLessThan(0.001);
    }
  });

  it('many strokes at the rim do not make the shape grow or shrink elsewhere', () => {
    let contours = [circle(50.3, 50.2, 5)];
    for (let k = 0; k < 20; k += 1) contours = stroke(contours, [[55.3, 50.2]], 2, k % 2 ? 'subtract' : 'add') ?? contours;
    expect(Math.abs(area(contours) - (Math.PI * 25 - lens(5, 5, 2)))).toBeLessThan(0.3);
  });

  it('a stroke past the edge of the image ends there', () => {
    const painted = stroke([], [[0, 60]], 5, 'add')!;
    const xs = Array.from(painted[0].points).filter((_, i) => i % 3 === 0);
    expect(Math.min(...xs)).toBeCloseTo(-0.5, 2);
    expect(stroke([], [[-30, 60]], 5, 'add')).toBeNull();
  });
});

it('a shape drawn around a contour thinner than a pixel touches it, so it does not become a hole @links:SRS-008 @testing:T8', () => {
  const nerve = circle(50.5, 50.5, 0.4);
  const around: Array<[number, number, number]> = [[45, 45, 3], [55, 45, 3], [55, 55, 3], [45, 55, 3]];
  expect(outlineTouchesSlice([nerve], volume, 3, around)).toBe(true);
  const merged = applySliceEdit([nerve], { slicePosition: 3, sopInstanceUID: 'sop' }, volume, { kind: 'outline', points: around }, 'add')!;
  expect(merged).toHaveLength(1);
  expect(area(merged)).toBeCloseTo(100, 1);
});
