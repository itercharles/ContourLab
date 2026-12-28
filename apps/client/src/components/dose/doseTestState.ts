import type { DvhResult, Structure, StructureSet } from '@contourlab/shared-types';
import { useStructureStore } from '../../core/store/structureStore';
import { useVolumeStore } from '../../core/store/volumeStore';

const SQUARE = [{ slicePosition: 0, isClosed: true, points: new Float32Array([0, 0, 0, 2, 0, 0, 2, 2, 0]) }] as unknown as Structure['contours'];

/** One image set with a PTV and a cord, for dose component tests. */
export function seedStructures(): Structure[] {
  const structures: Structure[] = [
    { id: 'ptv', name: 'PTV', type: 'PTV', color: [255, 0, 0], contours: SQUARE, isVisible: true },
    { id: 'cord', name: 'Cord', type: 'OAR', color: [0, 200, 0], contours: SQUARE, isVisible: true },
  ];
  const set = { id: 'ss', label: 'Set', referencedSeriesUID: 'series-a', structures, version: 1 } as StructureSet;
  useStructureStore.setState({ structureSets: [set], activeStructureSetId: 'ss', activeStructureId: null });
  useVolumeStore.setState({ activeSeriesUID: 'series-a' });
  return structures;
}

/** A DVH result whose dose falls linearly from `maxGy` to 0 over the volume. */
export function linearDvh(structureId: string, maxGy: number, volumeCc: number, complete = true): DvhResult {
  const curveDoseGy: number[] = [];
  const curveVolumeFraction: number[] = [];
  for (let i = 0; i <= 100; i += 1) {
    curveDoseGy.push((i / 100) * maxGy);
    curveVolumeFraction.push(1 - i / 100);
  }
  return {
    structureId,
    revision: 1,
    insideVolumeCc: volumeCc,
    outsideFraction: complete ? 0 : 0.25,
    complete,
    stats: { min: 0, max: maxGy, mean: maxGy / 2, d98: 0.02 * maxGy, d95: 0.05 * maxGy, d50: 0.5 * maxGy, d2: 0.98 * maxGy },
    curveDoseGy,
    curveVolumeFraction,
    sortedDoseGy: Float64Array.of(maxGy, maxGy / 2, 0),
    cumulativeVolumeCc: Float64Array.of(volumeCc / 3, (2 * volumeCc) / 3, volumeCc),
  };
}

/** Shows or hides a structure as the eye in the structure list does. */
export function setVisible(structureId: string, isVisible: boolean): void {
  useStructureStore.getState().setStructureVisible('ss', structureId, isVisible);
}
