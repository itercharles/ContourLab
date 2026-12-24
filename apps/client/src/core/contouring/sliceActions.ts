import { ContourEngine } from './ContourEngine';
import { findContourOnFrame, isContourOnFrame } from './contourOverlayUtils';
import { structureLoadBlock } from './structureGuard';
import { findPreviousContourSlice } from './previousContourSlice';
import { useAxialSliceStore } from '../store/axialSliceStore';
import { useStructureStore } from '../store/structureStore';
import { imagesPending, useVolumeStore } from '../store/volumeStore';
import { StructureSetManager } from '../structures/StructureSetManager';

export interface SliceActionResult {
  ok: boolean;
  message: string;
}

function resolveContext() {
  const volume = useVolumeStore.getState();
  const structures = useStructureStore.getState();
  const slice = useAxialSliceStore.getState();
  const set = structures.structureSets.find(
    (candidate) =>
      candidate.id === structures.activeStructureSetId &&
      candidate.referencedSeriesUID === volume.activeSeriesUID
  );
  const structure = set?.structures.find((candidate) => candidate.id === structures.activeStructureId);
  const series = volume.loadedSeries.find((candidate) => candidate.seriesUID === volume.activeSeriesUID);
  const loading = structureLoadBlock(volume.activeSeriesUID);
  if (loading) return { error: loading } as const;
  if (imagesPending(volume)) return { error: 'Wait until the images are shown.' } as const;
  if (!set || !structure) return { error: 'Create or select a structure first.' } as const;
  if (!slice.current) return { error: 'Show the axial view to use slice actions.' } as const;
  return { error: undefined, set, structure, series, slice: slice.current, frames: slice.frames } as const;
}

/** Remove the active structure's contours on the axial slice shown, as one undoable step. */
export function clearCurrentSlice(): SliceActionResult {
  const context = resolveContext();
  if (context.error !== undefined) return { ok: false, message: context.error };
  const { set, structure, series, slice } = context;

  if (structure.isLocked ?? false) return { ok: false, message: `Unlock ${structure.name} before clearing a slice.` };
  const onSlice = findContourOnFrame(structure.contours, slice.sopInstanceUID, slice.slicePosition, slice.tolerance);
  if (!onSlice) return { ok: false, message: `${structure.name} has no contour on this slice.` };

  const remaining = structure.contours.filter(
    (contour) => !isContourOnFrame(contour, slice.sopInstanceUID, slice.slicePosition, slice.tolerance)
  );
  const replaced = ContourEngine.replaceContours(set.id, structure.id, remaining, `Clear slice z=${slice.slicePosition}`);
  if (!replaced) return { ok: false, message: `Unlock ${structure.name} before clearing a slice.` };
  StructureSetManager.refreshVolume(set.id, structure.id, series?.volume.spacing[2] || 1);
  return { ok: true, message: `Cleared ${structure.name} on this slice.` };
}

/** Copy the active structure's contours from the nearest earlier slice that has them onto the slice shown. */
export function copyPreviousSlice(): SliceActionResult {
  const context = resolveContext();
  if (context.error !== undefined) return { ok: false, message: context.error };
  const { set, structure, series, slice, frames } = context;

  if (structure.isLocked ?? false) return { ok: false, message: `Unlock ${structure.name} before copying a slice.` };
  if (findContourOnFrame(structure.contours, slice.sopInstanceUID, slice.slicePosition, slice.tolerance)) {
    return { ok: false, message: `${structure.name} already has a contour on this slice. Clear the slice first.` };
  }
  const source = findPreviousContourSlice(structure.contours, frames, slice.sopInstanceUID, slice.tolerance);
  if (!source) return { ok: false, message: `No earlier slice has a ${structure.name} contour to copy.` };

  const result = ContourEngine.copyContoursFromSlice(set.id, structure.id, source.contours, {
    slicePosition: slice.slicePosition,
    sopInstanceUID: slice.sopInstanceUID,
  });
  if (!result.ok) {
    return {
      ok: false,
      message: result.reason === 'locked' ? `Unlock ${structure.name} before copying a slice.` : `${structure.name} already has a contour on this slice. Clear the slice first.`,
    };
  }
  StructureSetManager.refreshVolume(set.id, structure.id, series?.volume.spacing[2] || 1);
  return { ok: true, message: `Copied ${structure.name} from the previous slice.` };
}
