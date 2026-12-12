import type { Structure } from '@contourlab/shared-types';
import { useStructureStore } from '../../core/store/structureStore';
import { useVolumeStore } from '../../core/store/volumeStore';

const NONE: Structure[] = [];

/** Structures of the active structure set on the active image set, for the dose panel and DVH plot. */
export function useDoseStructures(): Structure[] {
  const activeSeriesUID = useVolumeStore((s) => s.activeSeriesUID);
  return useStructureStore((s) => {
    const set = s.structureSets.find((candidate) => candidate.id === s.activeStructureSetId && candidate.referencedSeriesUID === activeSeriesUID);
    return set?.structures ?? NONE;
  });
}

export function rgb(colour: [number, number, number]): string {
  return `rgb(${colour[0]}, ${colour[1]}, ${colour[2]})`;
}
