import type { ContourSlice } from '@contourlab/shared-types';
import { UndoRedoManager } from './UndoRedoManager';
import { structureEditBlock } from './structureGuard';
import { useStructureStore } from '../store/structureStore';

export interface FreehandContourData {
  points: Float32Array;  // [x,y,z, ...] in mm
  slicePosition: number;
  sopInstanceUID: string;
}

export type CopyContoursResult =
  | { ok: true; copied: number }
  | { ok: false; reason: 'no-structure' | 'locked' | 'loading' | 'no-source' | 'occupied' };

export const ContourEngine = {
  /**
   * Add a completed freehand or polygon contour to the active structure.
   */
  addContour(
    structureSetId: string,
    structureId: string,
    data: FreehandContourData
  ): boolean {
    const store = useStructureStore.getState();
    const ss = store.structureSets.find((s) => s.id === structureSetId);
    const structure = ss?.structures.find((s) => s.id === structureId);
    if (!structure || structureEditBlock(structureSetId, structureId)) return false;

    // A drawn contour is added beside the slice's other contours, never in place of them (SRS-008);
    // combining it with contours it overlaps is the caller's, through sliceEdit and replaceContours.
    const newSlice: ContourSlice = {
      referencedSOPInstanceUID: data.sopInstanceUID,
      slicePosition: data.slicePosition,
      points: data.points,
      isClosed: true,
    };

    UndoRedoManager.push({
      canApply: () => structureEditBlock(structureSetId, structureId),
      description: `Add contour at z=${data.slicePosition.toFixed(1)}`,
      execute: () => store.addContourSlice(structureSetId, structureId, newSlice),
      undo: () => {
        const current = useStructureStore
          .getState()
          .structureSets.find((s) => s.id === structureSetId)
          ?.structures.find((s) => s.id === structureId);
        if (!current) return;
        // Remove only the contour this command added; others on the same slice stay.
        store.updateStructure(structureSetId, structureId, {
          contours: current.contours.filter((c) => c.points !== newSlice.points),
        });
      },
    });

    return true;
  },

  /**
   * Replace one contour, the very object given, with an edited one (the Edit contour tool). Other
   * contours on the same slice are not touched. Undo puts the original back.
   */
  replaceContour(
    structureSetId: string,
    structureId: string,
    original: ContourSlice,
    data: FreehandContourData
  ): boolean {
    const store = useStructureStore.getState();
    const structure = store.structureSets
      .find((s) => s.id === structureSetId)
      ?.structures.find((s) => s.id === structureId);
    if (!structure || structureEditBlock(structureSetId, structureId)) return false;
    const index = structure.contours.indexOf(original);
    if (index < 0) return false;

    const before = structure.contours.map((c) => ({ ...c, points: new Float32Array(c.points) }));
    const edited: ContourSlice = {
      referencedSOPInstanceUID: data.sopInstanceUID,
      slicePosition: data.slicePosition,
      points: data.points,
      isClosed: true,
    };
    const after = structure.contours.map((c, i) => (i === index ? edited : { ...c, points: new Float32Array(c.points) }));

    UndoRedoManager.push({
      canApply: () => structureEditBlock(structureSetId, structureId),
      description: `Edit contour at z=${data.slicePosition.toFixed(1)}`,
      execute: () => store.updateStructure(structureSetId, structureId, { contours: after }),
      undo: () => store.updateStructure(structureSetId, structureId, { contours: before }),
    });
    return true;
  },

  addContours(
    structureSetId: string,
    structureId: string,
    slices: ContourSlice[],
    description = 'Add contours'
  ): boolean {
    if (slices.length === 0) return false;

    const store = useStructureStore.getState();
    const ss = store.structureSets.find((s) => s.id === structureSetId);
    const structure = ss?.structures.find((s) => s.id === structureId);
    if (!structure || structureEditBlock(structureSetId, structureId)) return false;

    const oldContours = structure.contours.map((contour) => ({
      ...contour,
      points: new Float32Array(contour.points),
    }));
    const nextContours = [
      ...oldContours.filter(
        (contour) => !slices.some((slice) => slice.slicePosition === contour.slicePosition)
      ),
      ...slices.map((slice) => ({ ...slice, points: new Float32Array(slice.points) })),
    ].sort((a, b) => a.slicePosition - b.slicePosition);

    UndoRedoManager.push({
      canApply: () => structureEditBlock(structureSetId, structureId),
      description,
      execute: () =>
        store.updateStructure(structureSetId, structureId, {
          contours: nextContours,
        }),
      undo: () =>
        store.updateStructure(structureSetId, structureId, {
          contours: oldContours,
        }),
    });

    return true;
  },

  replaceContours(
    structureSetId: string,
    structureId: string,
    slices: ContourSlice[],
    description = 'Replace contours'
  ): boolean {
    const store = useStructureStore.getState();
    const ss = store.structureSets.find((s) => s.id === structureSetId);
    const structure = ss?.structures.find((s) => s.id === structureId);
    if (!structure || structureEditBlock(structureSetId, structureId)) return false;

    const oldContours = structure.contours.map((contour) => ({
      ...contour,
      points: new Float32Array(contour.points),
    }));
    const nextContours = slices
      .map((slice) => ({ ...slice, points: new Float32Array(slice.points) }))
      .sort((a, b) => a.slicePosition - b.slicePosition);

    UndoRedoManager.push({
      canApply: () => structureEditBlock(structureSetId, structureId),
      description,
      execute: () =>
        store.updateStructure(structureSetId, structureId, {
          contours: nextContours,
        }),
      undo: () =>
        store.updateStructure(structureSetId, structureId, {
          contours: oldContours,
        }),
    });

    return true;
  },

  /**
   * Delete the contours of a structure for which `isOnSlice` holds, as one undoable step. The caller
   * says what lies on the slice, by image or by position with a tolerance: positions are not exact.
   */
  deleteContourOnSlice(
    structureSetId: string,
    structureId: string,
    isOnSlice: (contour: ContourSlice) => boolean,
    slicePosition: number
  ): boolean {
    const store = useStructureStore.getState();
    const ss = store.structureSets.find((s) => s.id === structureSetId);
    const structure = ss?.structures.find((s) => s.id === structureId);
    if (!structure || structureEditBlock(structureSetId, structureId)) return false;

    const before = structure.contours;
    const after = before.filter((contour) => !isOnSlice(contour));
    if (after.length === before.length) return false;

    UndoRedoManager.push({
      canApply: () => structureEditBlock(structureSetId, structureId),
      description: `Delete contour at z=${slicePosition.toFixed(1)}`,
      execute: () => store.updateStructure(structureSetId, structureId, { contours: after }),
      undo: () => store.updateStructure(structureSetId, structureId, { contours: before }),
    });

    return true;
  },

  /**
   * Copy the contours of one slice onto another slice of the same structure as one undoable step.
   * The copy is placed on the target slice's own position and image; it never replaces a contour.
   */
  copyContoursFromSlice(
    structureSetId: string,
    structureId: string,
    source: ContourSlice[],
    target: { slicePosition: number; sopInstanceUID: string }
  ): CopyContoursResult {
    const store = useStructureStore.getState();
    const ss = store.structureSets.find((s) => s.id === structureSetId);
    const structure = ss?.structures.find((s) => s.id === structureId);
    if (!structure) return { ok: false, reason: 'no-structure' };
    if (structure.isLocked ?? false) return { ok: false, reason: 'locked' };
    if (structureEditBlock(structureSetId, structureId)) return { ok: false, reason: 'loading' };
    if (source.length === 0) return { ok: false, reason: 'no-source' };
    const occupied = structure.contours.some(
      (c) =>
        c.slicePosition === target.slicePosition ||
        c.referencedSOPInstanceUID === target.sopInstanceUID
    );
    if (occupied) return { ok: false, reason: 'occupied' };

    const copies: ContourSlice[] = source.map((slice) => {
      const points = new Float32Array(slice.points);
      for (let i = 2; i < points.length; i += 3) points[i] = target.slicePosition;
      return {
        ...slice,
        referencedSOPInstanceUID: target.sopInstanceUID,
        slicePosition: target.slicePosition,
        points,
      };
    });
    const added = copies.length;
    const before = structure.contours.map((c) => ({ ...c, points: new Float32Array(c.points) }));
    const after = [...before.map((c) => ({ ...c, points: new Float32Array(c.points) })), ...copies].sort(
      (a, b) => a.slicePosition - b.slicePosition
    );

    UndoRedoManager.push({
      canApply: () => structureEditBlock(structureSetId, structureId),
      description: `Copy contour to z=${target.slicePosition.toFixed(1)}`,
      execute: () => store.updateStructure(structureSetId, structureId, { contours: after }),
      undo: () => store.updateStructure(structureSetId, structureId, { contours: before }),
    });

    return { ok: true, copied: added };
  },
};
