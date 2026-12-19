import type { DoseGrid } from '@contourlab/shared-types';

type Vec3 = [number, number, number];

export interface TestGridOptions {
  dimensions?: [number, number, number];
  origin?: Vec3;
  rowDirection?: Vec3;
  columnDirection?: Vec3;
  pixelSpacing?: [number, number];
  frameOffsets?: number[];
  dose?: (point: Vec3) => number;
  sopInstanceUID?: string;
  summationType?: string;
  doseType?: string;
  description?: string;
  frameOfReferenceUID?: string;
  referencedPlanSopInstanceUID?: string | null;
}

/** Patient position of voxel (i, j, k) of a grid: origin + i·col spacing·row dir + j·row spacing·col dir + offset·normal. */
export function voxelPosition(grid: Pick<DoseGrid, 'origin' | 'rowDirection' | 'columnDirection' | 'pixelSpacing' | 'frameOffsets'>, i: number, j: number, k: number): Vec3 {
  const r = grid.rowDirection;
  const c = grid.columnDirection;
  const n: Vec3 = [r[1] * c[2] - r[2] * c[1], r[2] * c[0] - r[0] * c[2], r[0] * c[1] - r[1] * c[0]];
  const w = grid.frameOffsets[k];
  return [0, 1, 2].map((a) => grid.origin[a] + r[a] * i * grid.pixelSpacing[1] + c[a] * j * grid.pixelSpacing[0] + n[a] * w) as Vec3;
}

/** A dose grid whose stored values are an analytic dose at the voxel centres (test helper). */
export function makeTestGrid(options: TestGridOptions = {}): DoseGrid {
  const dimensions = options.dimensions ?? [5, 5, 5];
  const frameOffsets = options.frameOffsets ?? Array.from({ length: dimensions[2] }, (_, k) => k);
  const base = {
    origin: options.origin ?? ([0, 0, 0] as Vec3),
    rowDirection: options.rowDirection ?? ([1, 0, 0] as Vec3),
    columnDirection: options.columnDirection ?? ([0, 1, 0] as Vec3),
    pixelSpacing: options.pixelSpacing ?? ([1, 1] as [number, number]),
    frameOffsets,
  };
  const dose = options.dose ?? (() => 1);
  const [columns, rows, frames] = dimensions;
  const doseGy = new Float32Array(columns * rows * frames);
  let maxDoseGy = 0;
  let minDoseGy = Infinity;
  for (let k = 0; k < frames; k += 1) {
    for (let j = 0; j < rows; j += 1) {
      for (let i = 0; i < columns; i += 1) {
        const value = dose(voxelPosition(base, i, j, k));
        doseGy[k * rows * columns + j * columns + i] = value;
        maxDoseGy = Math.max(maxDoseGy, value);
        minDoseGy = Math.min(minDoseGy, value);
      }
    }
  }
  return {
    sopInstanceUID: options.sopInstanceUID ?? '1.2.3.dose',
    seriesInstanceUID: '1.2.3.dose.series',
    frameOfReferenceUID: options.frameOfReferenceUID ?? '1.2.3.for',
    description: options.description ?? 'Test dose',
    doseType: options.doseType ?? 'PHYSICAL',
    summationType: options.summationType ?? 'PLAN',
    dimensions,
    ...base,
    doseGy,
    maxDoseGy,
    minDoseGy: doseGy.length > 0 ? minDoseGy : 0,
    referencedPlanSopInstanceUID: options.referencedPlanSopInstanceUID ?? null,
    derived: null,
  };
}
