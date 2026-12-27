import type { DoseGrid } from '@contourlab/shared-types';
import { createDoseSampler, sampleDose } from './doseSampling';

type Vec3 = [number, number, number];

export type CombineOperation = 'sum' | 'difference';
export type CombineResult = { ok: true; grid: DoseGrid } | { ok: false; reason: string };

const refuse = (reason: string): CombineResult => ({ ok: false, reason });

export function doseLabel(grid: DoseGrid): string {
  return grid.description || grid.sopInstanceUID;
}

/** Position of voxel (i, j, k) of a grid in patient coordinates. */
function voxelPosition(grid: DoseGrid, i: number, j: number, k: number): Vec3 {
  const r = grid.rowDirection;
  const c = grid.columnDirection;
  const n: Vec3 = [r[1] * c[2] - r[2] * c[1], r[2] * c[0] - r[0] * c[2], r[0] * c[1] - r[1] * c[0]];
  const w = grid.frameOffsets[k];
  return [0, 1, 2].map((a) => grid.origin[a] + r[a] * i * grid.pixelSpacing[1] + c[a] * j * grid.pixelSpacing[0] + n[a] * w) as Vec3;
}

/** Why two doses cannot be combined, or compared on one DVH, or null when they are alike enough (SYS-029 T4, T8). */
export function alikeRefusal(first: DoseGrid, second: DoseGrid, purpose: 'combined' | 'compared'): string | null {
  if (first.sopInstanceUID === second.sopInstanceUID) return 'The second dose is the first dose; choose a different dose.';
  if (first.frameOfReferenceUID !== second.frameOfReferenceUID) {
    return `The two doses have different frames of reference, so they cannot be ${purpose}.`;
  }
  if (first.doseType !== second.doseType) {
    return `The doses are of different types (${first.doseType} and ${second.doseType}), so they cannot be ${purpose}.`;
  }
  if (!first.summationType || !second.summationType) {
    return `A dose does not state what it covers (summation type), so it cannot be ${purpose}.`;
  }
  if (first.summationType !== second.summationType) {
    return `The doses cover different things (${first.summationType} and ${second.summationType}), so they cannot be ${purpose}.`;
  }
  return null;
}

export function combinationRefusal(first: DoseGrid, second: DoseGrid): string | null {
  return alikeRefusal(first, second, 'combined');
}

/** A sum of two doses that name the same RT Plan counts that plan twice (SYS-029 T7). */
export function doubleCountingWarning(first: DoseGrid, second: DoseGrid): string | null {
  const plan = first.referencedPlanSopInstanceUID;
  return plan && plan === second.referencedPlanSopInstanceUID
    ? 'Both doses were calculated for the same RT Plan, so the sum counts that plan twice.'
    : null;
}

/**
 * Sum, or second minus first, of two doses on the first dose's voxel lattice, limited to the box of
 * voxels the second dose covers (SRS-068, SWDD-027). The second dose is interpolated at each voxel
 * centre as for the dose under the cursor. A voxel the second dose does not cover is never given a
 * value: when the box would hold one, the combination is refused.
 */
export function combineDoses(first: DoseGrid, second: DoseGrid, operation: CombineOperation): CombineResult {
  const refusal = combinationRefusal(first, second);
  if (refusal) return refuse(refusal);

  const sampler = createDoseSampler(second);
  const [columns, rows, frames] = first.dimensions;
  let i0 = columns, i1 = -1, j0 = rows, j1 = -1, k0 = frames, k1 = -1;
  let covered = 0;
  for (let k = 0; k < frames; k += 1) {
    for (let j = 0; j < rows; j += 1) {
      for (let i = 0; i < columns; i += 1) {
        if (sampleDose(sampler, voxelPosition(first, i, j, k)) === null) continue;
        covered += 1;
        if (i < i0) i0 = i;
        if (i > i1) i1 = i;
        if (j < j0) j0 = j;
        if (j > j1) j1 = j;
        if (k < k0) k0 = k;
        if (k > k1) k1 = k;
      }
    }
  }
  if (covered === 0) return refuse('The two doses have no voxel in common, so they cannot be combined.');
  const boxColumns = i1 - i0 + 1;
  const boxRows = j1 - j0 + 1;
  const boxFrames = k1 - k0 + 1;
  if (covered !== boxColumns * boxRows * boxFrames) {
    return refuse('The second dose does not cover a whole block of the first dose\'s grid (its grid is rotated or shaped differently), so they cannot be combined.');
  }

  const doseGy = new Float32Array(boxColumns * boxRows * boxFrames);
  let maxDoseGy = -Infinity;
  let minDoseGy = Infinity;
  let index = 0;
  for (let k = k0; k <= k1; k += 1) {
    for (let j = j0; j <= j1; j += 1) {
      for (let i = i0; i <= i1; i += 1) {
        const other = sampleDose(sampler, voxelPosition(first, i, j, k));
        if (other === null) return refuse('The second dose does not cover a voxel of the combined region, so they cannot be combined.');
        const own = first.doseGy[k * rows * columns + j * columns + i];
        const value = operation === 'sum' ? own + other : other - own;
        doseGy[index] = value;
        index += 1;
        if (value > maxDoseGy) maxDoseGy = value;
        if (value < minDoseGy) minDoseGy = value;
      }
    }
  }

  const firstLabel = doseLabel(first);
  const secondLabel = doseLabel(second);
  return {
    ok: true,
    grid: {
      sopInstanceUID: `derived:${operation}:${first.sopInstanceUID}:${second.sopInstanceUID}`,
      seriesInstanceUID: '',
      frameOfReferenceUID: first.frameOfReferenceUID,
      description: operation === 'sum' ? `Sum of ${firstLabel} and ${secondLabel}` : `${secondLabel} minus ${firstLabel}`,
      doseType: first.doseType,
      summationType: first.summationType,
      dimensions: [boxColumns, boxRows, boxFrames],
      origin: voxelPosition(first, i0, j0, k0),
      rowDirection: first.rowDirection,
      columnDirection: first.columnDirection,
      pixelSpacing: first.pixelSpacing,
      frameOffsets: first.frameOffsets.slice(k0, k1 + 1).map((offset) => offset - first.frameOffsets[k0]),
      doseGy,
      maxDoseGy,
      minDoseGy,
      referencedPlanSopInstanceUID: null,
      derived: { operation, firstLabel, secondLabel },
    },
  };
}
