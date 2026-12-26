import type { ContourSlice, DoseGrid, DvhResult, Structure, Volume } from '@contourlab/shared-types';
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

  const doses: number[] = [];
  const weights: number[] = [];
  let outside = 0;
  for (const position of slicePositions) {
    const contours = sliceContoursAtPosition(input.contours, position, tolerance);
    if (contours.length === 0) continue;
    const first = contours[0].points;
    const k = worldToContinuousVoxel([first[0], first[1], first[2]], volume)[2];
    const weight = area * slabThickness(position, positions, volume.spacing[2] || 1);
    const mask = rasterizeContoursToMask(contours, volume);
    for (let j = 0; j < height; j += 1) {
      for (let i = 0; i < width; i += 1) {
        if (!mask[j * width + i]) continue;
        const dose = sampleDose(sampler, voxelToWorld([i, j, k], volume));
        if (dose === null) {
          outside += weight;
        } else {
          doses.push(dose);
          weights.push(weight);
        }
      }
    }
  }

  const order = doses.map((_, index) => index).sort((a, b) => doses[b] - doses[a]);
  const sortedDoseGy = Float64Array.from(order, (index) => doses[index]);
  const cumulativeVolumeCc = new Float64Array(order.length);
  let running = 0;
  for (let i = 0; i < order.length; i += 1) {
    running += weights[order[i]];
    cumulativeVolumeCc[i] = running / 1000;
  }
  const inside = running;
  const total = inside + outside;
  const outsideFraction = total > 0 ? outside / total : 0;

  const result: DvhResult = {
    structureId: input.structureId,
    revision: input.revision,
    insideVolumeCc: inside / 1000,
    outsideFraction,
    complete: outside === 0,
    stats: null,
    curveDoseGy: [],
    curveVolumeFraction: [],
    sortedDoseGy,
    cumulativeVolumeCc,
  };
  if (inside <= 0) return result;

  let weighted = 0;
  for (let i = 0; i < doses.length; i += 1) weighted += doses[i] * weights[i];
  const doseAt = (percent: number) => doseAtVolume(result, (percent / 100) * result.insideVolumeCc);
  result.stats = {
    min: sortedDoseGy[sortedDoseGy.length - 1],
    max: sortedDoseGy[0],
    mean: weighted / inside,
    d98: doseAt(98),
    d95: doseAt(95),
    d50: doseAt(50),
    d2: doseAt(2),
  };

  // Plot curve: share of the inside volume receiving at least each 0.01 Gy step.
  const maxDose = sortedDoseGy[0];
  const steps = Math.ceil(maxDose / CURVE_BIN_GY) + 1;
  let pointer = sortedDoseGy.length - 1;
  let below = 0;
  for (let s = 0; s <= steps; s += 1) {
    const dose = s * CURVE_BIN_GY;
    while (pointer >= 0 && sortedDoseGy[pointer] < dose - DOSE_TOLERANCE_GY) {
      below += weights[order[pointer]];
      pointer -= 1;
    }
    result.curveDoseGy.push(dose);
    result.curveVolumeFraction.push(Math.max(0, (inside - below) / inside));
  }
  return result;
}

// 1e-9 mm3, the slack the statistics have always used, so D98, D95, D50 and D2 do not move.
const VOLUME_TOLERANCE_CC = 1e-12;

/**
 * The lowest dose received by the hottest `cc` of the structure's inside volume (Dxcc; Dx% with
 * cc = x% of the inside volume): the dose of the first sorted sample whose cumulative volume
 * reaches it. The one definition of Dx, used by the statistics and the clinical goals (SWDD-024).
 */
export function doseAtVolume(result: DvhResult, cc: number): number {
  const { sortedDoseGy, cumulativeVolumeCc } = result;
  for (let i = 0; i < cumulativeVolumeCc.length; i += 1) {
    if (cumulativeVolumeCc[i] >= cc - VOLUME_TOLERANCE_CC) return sortedDoseGy[i];
  }
  return sortedDoseGy[sortedDoseGy.length - 1];
}

/** Volume in cm3 receiving at least `doseGy` (Vd). */
export function volumeAtLeast(result: DvhResult, doseGy: number): number {
  const { sortedDoseGy, cumulativeVolumeCc } = result;
  let lo = 0;
  let hi = sortedDoseGy.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedDoseGy[mid] >= doseGy - DOSE_TOLERANCE_GY) lo = mid + 1;
    else hi = mid;
  }
  return lo === 0 ? 0 : cumulativeVolumeCc[lo - 1];
}
