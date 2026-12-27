import { describe, expect, it } from 'vitest';
import type { Structure, Volume } from '@contourlab/shared-types';
import { radiograph, silhouette } from './beamAnatomy';
import { beamFrame, projectPoint, type BeamFrame } from './beamsEyeView';
import { testBeam, testPoint } from './testBeam';

const RASTER = { nx: 161, ny: 121, cell: 1 };

function frameAt(gantry: number, patientPosition = 'HFS'): BeamFrame {
  const placed = beamFrame(testBeam({ patientPosition, controlPoints: [testPoint({ gantry })] }), 0, patientPosition);
  if (!placed.ok) throw new Error(placed.reason);
  return placed.frame;
}

/** Lung of 120 mm with a dense ball of 8 mm at (25, 15, 20); direction cosines as given, the same patient. */
function lung(signs: [number, number, number]): Volume {
  const n = 61;
  const pixelData = new Int16Array(n ** 3);
  const at = (sign: number, i: number) => sign * (-60 + 2 * i);
  for (let k = 0; k < n; k += 1) for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) {
    const isBall = Math.hypot(at(signs[0], i) - 25, at(signs[1], j) - 15, at(signs[2], k) - 20) <= 8;
    pixelData[k * n * n + j * n + i] = isBall ? 3000 : -850;
  }
  return {
    seriesUID: 's', dimensions: [n, n, n], spacing: [2, 2, 2], origin: signs.map((s) => s * -60) as [number, number, number],
    directionCosines: [signs[0], 0, 0, 0, signs[1], 0, 0, 0, signs[2]], pixelData, windowCenter: 40, windowWidth: 400,
  };
}

/** The centre of the brightest points, in mm from the axis. */
function brightest(grey: Uint8ClampedArray): [number, number] {
  const top = Math.max(...grey);
  let x = 0;
  let y = 0;
  let count = 0;
  grey.forEach((value, i) => {
    if (value < top * 0.97) return;
    x += (i % RASTER.nx) - (RASTER.nx - 1) / 2;
    y += (RASTER.ny - 1) / 2 - Math.floor(i / RASTER.nx);
    count += 1;
  });
  return [x / count, y / count];
}

describe('radiograph @links:SRS-076', () => {
  it.each([
    [0, [1, 1, 1]], [90, [1, 1, 1]], [180, [1, 1, 1]], [215, [1, 1, 1]], [0, [-1, -1, 1]], [300, [-1, 1, -1]],
  ] as Array<[number, [number, number, number]]>)('shows a dense ball where the source sees it: gantry %d, directions %j @testing:T5', (gantry, signs) => {
    const frame = frameAt(gantry);
    const [u, v] = brightest(radiograph(lung(signs), frame, RASTER));
    const expected = projectPoint(frame, 25, 15, 20);
    expect(Math.abs(u - (expected?.[0] ?? NaN))).toBeLessThan(1.5);
    expect(Math.abs(v - (expected?.[1] ?? NaN))).toBeLessThan(1.5);
  });

  it('is black where no ray meets the images @testing:T5', () => {
    expect(radiograph(lung([1, 1, 1]), frameAt(0), RASTER)[0]).toBe(0);
  });
});

describe('silhouette @links:SRS-076', () => {
  /** A ball of 20 mm radius at (15, 10, 5) on slices 2 mm apart. */
  const positions = Array.from({ length: 41 }, (_, i) => -40 + 2 * i);
  const ball = {
    id: 'b', name: 'Ball', type: 'PTV', color: [255, 0, 0], isLocked: false, isVisible: true, volume_cc: 0,
    contours: positions.flatMap((z) => {
      const r = Math.sqrt(400 - (z - 5) ** 2);
      if (!(r > 0)) return [];
      const points = Array.from({ length: 72 }, (_, i) => [15 + r * Math.cos((i * Math.PI) / 36), 10 + r * Math.sin((i * Math.PI) / 36), z]).flat();
      return [{ referencedSOPInstanceUID: '', slicePosition: z, isClosed: true, points: new Float32Array(points) }];
    }),
  } as unknown as Structure;

  it.each([[0, 'HFS'], [90, 'HFS'], [140, 'HFS'], [0, 'FFS']])('outlines a ball where the source sees it: gantry %d, %s @testing:T6', (gantry, position) => {
    const frame = frameAt(gantry, position);
    const lines = silhouette(ball, positions, 2, frame, RASTER);
    const xs = lines.flatMap(([x1, , x2]) => [x1, x2]).map((x) => x - 80);
    const ys = lines.flatMap(([, y1, , y2]) => [y1, y2]).map((y) => 60 - y);
    const [u, v] = projectPoint(frame, 15, 10, 5) ?? [NaN, NaN];
    const d = [15, 10, 5].reduce((sum, value, a) => sum + value * frame.towardSource[a], 0);
    const r = (20 * 1000) / (1000 - d);
    for (const [found, expected] of [[Math.min(...xs), u - r], [Math.max(...xs), u + r], [Math.min(...ys), v - r], [Math.max(...ys), v + r]]) {
      expect(Math.abs(found - expected)).toBeLessThan(1.6);
    }
  });
});
