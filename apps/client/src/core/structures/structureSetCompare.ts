import type { ContourSlice, Structure, StructureSet } from '@contourlab/shared-types';
import { outlineDistanceMm } from './outlineDistance';

export interface StructureComparisonRow {
  /** Unique within a comparison, also when several ROIs have the same name. */
  key: string;
  name: string;
  status: 'added' | 'removed' | 'changed' | 'unchanged';
  currentStructureId?: string;
  previousStructureId?: string;
  targetSlicePosition?: number;
  /** Undefined when either volume is not known. */
  volumeDeltaCc?: number;
  sliceDelta: number;
  /** Largest distance between the two outlines on the slices they share. */
  outlineDistanceMm: number;
  typeChange?: string;
}

export interface StructureSetComparison {
  addedCount: number;
  removedCount: number;
  changedCount: number;
  rows: StructureComparisonRow[];
}

export const VOLUME_TOLERANCE_CC = 0.1;
export const OUTLINE_TOLERANCE_MM = 0.1;
const SAME_SLICE_MM = 0.01;

/** ROIs by name; the second ROI with a name is paired with the second one of the other set. */
function byName(structureSet: StructureSet): Map<string, Structure> {
  const seen = new Map<string, number>();
  return new Map(structureSet.structures.map((structure) => {
    const name = structure.name.trim().toUpperCase();
    const occurrence = (seen.get(name) ?? 0) + 1;
    seen.set(name, occurrence);
    return [`${name}#${occurrence}`, structure];
  }));
}

function bySlice(structure: Structure | undefined): Map<number, ContourSlice[]> {
  const slices = new Map<number, ContourSlice[]>();
  for (const contour of structure?.contours ?? []) {
    if (contour.points.length === 0) continue;
    const slice = Math.round(contour.slicePosition / SAME_SLICE_MM);
    const onSlice = slices.get(slice);
    if (onSlice) onSlice.push(contour);
    else slices.set(slice, [contour]);
  }
  return new Map([...slices].sort(([a], [b]) => a - b));
}

function compareStructures(key: string, previous?: Structure, current?: Structure): StructureComparisonRow {
  const before = bySlice(previous);
  const after = bySlice(current);
  const firstOnlyIn = (slices: Map<number, ContourSlice[]>, other: Map<number, ContourSlice[]>) =>
    [...slices].find(([slice]) => !other.has(slice))?.[1][0].slicePosition;
  const firstOf = (slices: Map<number, ContourSlice[]>) => [...slices.values()][0]?.[0].slicePosition;

  let largestDistance = 0;
  let farthestSlice: number | undefined;
  for (const [slice, contours] of after) {
    const earlier = before.get(slice);
    if (!earlier) continue;
    const distance = outlineDistanceMm(earlier, contours);
    if (distance > largestDistance) {
      largestDistance = distance;
      farthestSlice = contours[0].slicePosition;
    }
  }

  const volumeOf = (structure?: Structure) => (structure && structure.contours.length > 0 ? structure.volume_cc : 0);
  const previousVolume = volumeOf(previous);
  const currentVolume = volumeOf(current);
  const volumeDeltaCc =
    previousVolume === undefined || currentVolume === undefined ? undefined : currentVolume - previousVolume;
  const addedSlice = firstOnlyIn(after, before);
  const removedSlice = firstOnlyIn(before, after);
  const typeChange =
    previous && current && previous.type !== current.type ? `${previous.type} → ${current.type}` : undefined;

  let status: StructureComparisonRow['status'] = 'unchanged';
  if (!previous) status = 'added';
  else if (!current) status = 'removed';
  else if (
    typeChange !== undefined ||
    addedSlice !== undefined ||
    removedSlice !== undefined ||
    Math.abs(volumeDeltaCc ?? 0) >= VOLUME_TOLERANCE_CC ||
    largestDistance > OUTLINE_TOLERANCE_MM
  ) status = 'changed';

  return {
    key,
    name: current?.name ?? previous?.name ?? key,
    status,
    currentStructureId: current?.id,
    previousStructureId: previous?.id,
    targetSlicePosition: addedSlice ?? removedSlice ?? farthestSlice ?? firstOf(after) ?? firstOf(before),
    volumeDeltaCc,
    sliceDelta: after.size - before.size,
    outlineDistanceMm: largestDistance,
    typeChange,
  };
}

export function compareStructureSets(previous: StructureSet, current: StructureSet): StructureSetComparison {
  const previousByName = byName(previous);
  const currentByName = byName(current);
  const rows = [...new Set([...previousByName.keys(), ...currentByName.keys()])]
    .sort()
    .map((key) => compareStructures(key, previousByName.get(key), currentByName.get(key)));
  const count = (status: StructureComparisonRow['status']) => rows.filter((row) => row.status === status).length;

  return {
    addedCount: count('added'),
    removedCount: count('removed'),
    changedCount: count('changed'),
    rows,
  };
}
