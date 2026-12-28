import type { ContourSlice, DoseGrid, DvhResult, DvhSamples, Structure, Volume } from '@contourlab/shared-types';
import { rasterizeContoursToMask, sliceContoursAtPosition, sliceTolerance } from '../contouring/sliceMask';
import { voxelToWorld, worldToContinuousVoxel } from '../rendering/threeDGeometry';
import { slabThickness } from '../structures/VolumeCalculator';
import { createDoseSampler, sampleDose } from './doseSampling';

/** The volume geometry the DVH needs; pixel data is not used (and is not sent to the worker). */
export type DvhVolume = Pick<Volume, 'dimensions' | 'spacing' | 'origin' | 'directionCosines'>;

export interface DvhInput {
  structureId: string;
  revision: number;
  contours: ContourSlice[];
  volume: DvhVolume;
  /** z positions of the image slices, for the slab thickness of each slice. */
  slicePositions: number[];
}

/** A structure's curve and statistics are shown while the structure is shown (SRS-062); without contours it has none. */
export function isPlotted(structure: Structure): boolean {
  return structure.isVisible !== false && structure.contours.length > 0;
}

const CURVE_BIN_GY = 0.01;
const SAME_SLICE_MM = 0.01;
// Dose values are float32; a dose that is a curve step or an entered dose up to rounding counts as reaching it.
const DOSE_TOLERANCE_GY = 1e-5;

/**
 * Cumulative DVH and statistics from the dose at the centre of every image voxel inside the
 * structure (SWDD-023). Voxels whose centre lies outside the dose grid count toward the outside
 * volume, never as 0 Gy. Statistics are taken from the sorted samples, not from histogram bins.
 */
export function computeDvh(grid: DoseGrid, input: DvhInput): DvhResult {
  const sampler = createDoseSampler(grid);
  const volume = input.volume as Volume;
  const width = volume.dimensions[0];
  const height = volume.dimensions[1];
  const area = volume.spacing[0] * volume.spacing[1];
  const positions = [...input.slicePositions].sort((a, b) => a - b);
  const tolerance = sliceTolerance(volume);

  const slicePositions: number[] = [];
  for (const contour of input.contours) {
    if (!slicePositions.some((p) => Math.abs(p - contour.slicePosition) <= SAME_SLICE_MM)) {
      slicePositions.push(contour.slicePosition);
    }
  }

  // Voxels of one slab thickness weigh the same. They are counted before they are sampled, so each
  // array is allocated once: the body outline of a large CT has tens of millions of voxels.
  const slices: Array<{ mask: Uint8Array; k: number; weight: number }> = [];
  const counts = new Map<number, number>();
  for (const position of slicePositions) {
    const contours = sliceContoursAtPosition(input.contours, position, tolerance);
    if (contours.length === 0) continue;
    const first = contours[0].points;
    const k = worldToContinuousVoxel([first[0], first[1], first[2]], volume)[2];
    const weight = area * slabThickness(position, positions, volume.spacing[2] || 1);
    const mask = rasterizeContoursToMask(contours, volume);
    let count = 0;
    for (let index = 0; index < mask.length; index += 1) count += mask[index];
    counts.set(weight, (counts.get(weight) ?? 0) + count);
    slices.push({ mask, k, weight });
  }

  const groups = new Map([...counts].map(([weight, count]) => [weight, { doses: new Float64Array(count), filled: 0 }]));
  let outside = 0;
  let sampled = 0;
  let weighted = 0;
  for (const { mask, k, weight } of slices) {
    const group = groups.get(weight);
    if (!group) continue;
    for (let j = 0; j < height; j += 1) {
      for (let i = 0; i < width; i += 1) {
        if (!mask[j * width + i]) continue;
        const dose = sampleDose(sampler, voxelToWorld([i, j, k], volume));
        if (dose === null) {
          outside += weight;
        } else {
          group.doses[group.filled] = dose;
          group.filled += 1;
          sampled += weight;
          weighted += dose * weight;
        }
      }
    }
  }

  const samples: DvhSamples[] = [];
  for (const [weight, { doses, filled }] of groups) {
    if (filled === 0) continue;
    // Copied only when part of the structure is outside the grid, so no unused values are kept.
    samples.push({ voxelCc: weight / 1000, sortedDoseGy: (filled === doses.length ? doses : doses.slice(0, filled)).sort() });
  }
  const inside = samples.reduce((sum, { voxelCc, sortedDoseGy }) => sum + voxelCc * sortedDoseGy.length, 0);

  const result: DvhResult = {
    structureId: input.structureId,
    revision: input.revision,
    insideVolumeCc: inside,
    outsideFraction: sampled + outside > 0 ? outside / (sampled + outside) : 0,
    complete: outside === 0,
    stats: null,
    curveDoseGy: [],
    curveVolumeFraction: [],
    samples,
  };
  if (inside <= 0) return result;

  const doseAt = (percent: number) => doseAtVolume(result, (percent / 100) * inside);
  const [min, max] = doseRange(samples);
  result.stats = { min, max, mean: weighted / sampled, d98: doseAt(98), d95: doseAt(95), d50: doseAt(50), d2: doseAt(2) };

  // Plot curve: share of the inside volume receiving at least each 0.01 Gy step.
  const steps = Math.ceil(max / CURVE_BIN_GY) + 1;
  for (let s = 0; s <= steps; s += 1) {
    const dose = s * CURVE_BIN_GY;
    result.curveDoseGy.push(dose);
    result.curveVolumeFraction.push(volumeAtLeast(result, dose) / inside);
  }
  return result;
}

function doseRange(samples: DvhSamples[]): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const { sortedDoseGy } of samples) {
    min = Math.min(min, sortedDoseGy[0]);
    max = Math.max(max, sortedDoseGy[sortedDoseGy.length - 1]);
  }
  return [min, max];
}

/** Volume in cm3 of the samples of at least exactly `doseGy`. */
function volumeFrom(samples: DvhSamples[], doseGy: number): number {
  let cc = 0;
  for (const { voxelCc, sortedDoseGy } of samples) {
    let lo = 0;
    let hi = sortedDoseGy.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sortedDoseGy[mid] >= doseGy) hi = mid;
      else lo = mid + 1;
    }
    cc += (sortedDoseGy.length - lo) * voxelCc;
  }
  return cc;
}

// 1e-9 mm3, the slack the statistics have always used, so D98, D95, D50 and D2 do not move.
const VOLUME_TOLERANCE_CC = 1e-12;

/**
 * The lowest dose received by the hottest `cc` of the structure's inside volume (Dxcc; Dx% with
 * cc = x% of the inside volume): the highest sample dose at or above which the volume reaches it.
 * The one definition of Dx, used by the statistics and the clinical goals (SWDD-024).
 */
export function doseAtVolume(result: DvhResult, cc: number): number {
  const { samples } = result;
  const reaches = (doseGy: number) => volumeFrom(samples, doseGy) >= cc - VOLUME_TOLERANCE_CC;
  let [lo, hi] = doseRange(samples);
  if (reaches(hi)) return hi;
  // The volume changes only at a sample, so the last value that reaches it is a sample's dose.
  for (;;) {
    const mid = lo + (hi - lo) / 2;
    if (mid <= lo || mid >= hi) return lo;
    if (reaches(mid)) lo = mid;
    else hi = mid;
  }
}

/** Volume in cm3 receiving at least `doseGy` (Vd). */
export function volumeAtLeast(result: DvhResult, doseGy: number): number {
  return volumeFrom(result.samples, doseGy - DOSE_TOLERANCE_GY);
}
