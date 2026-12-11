import { beforeEach, describe, expect, it } from 'vitest';
import type { ContourSlice, Structure, StructureSet } from '@contourlab/shared-types';
import { clearCurrentSlice, copyPreviousSlice } from '../sliceActions';
import { findContourOnFrame } from '../contourOverlayUtils';
import { UndoRedoManager } from '../UndoRedoManager';
import { useAxialSliceStore } from '../../store/axialSliceStore';
import { useStructureStore } from '../../store/structureStore';
import { useVolumeStore, type LoadedSeries } from '../../store/volumeStore';

const FRAMES = [0, 1, 2, 3, 4].map((z, i) => ({ sopInstanceUID: `uid-${i}`, sliceLocation: z }));

function piece(index: number, xs: number[] = [0, 4, 4, 0]): ContourSlice {
  const z = FRAMES[index].sliceLocation;
  return {
    referencedSOPInstanceUID: FRAMES[index].sopInstanceUID,
    slicePosition: z,
    points: new Float32Array([xs[0], 0, z, xs[1], 0, z, xs[2], 4, z, xs[3], 4, z]),
    isClosed: true,
  };
}

function setup(contours: ContourSlice[], patch: Partial<Structure> = {}, showing = 2) {
  const structure: Structure = {
    id: 'struct-1', name: 'PTV', type: 'PTV', color: [0, 0, 255], contours,
    isVisible: true, isLocked: false, volume_cc: 0, ...patch,
  };
  const set: StructureSet = { id: 'ss-1', label: 'Set', referencedSeriesUID: 'series-a', structures: [structure], version: 1 };
  useStructureStore.setState({ structureSets: [set], activeStructureSetId: 'ss-1', activeStructureId: 'struct-1' });
  useVolumeStore.setState({
    loadedSeries: [{
      seriesUID: 'series-a',
      volume: { spacing: [1, 1, 1] },
      series: { instances: FRAMES.map((f) => ({ sopInstanceUID: f.sopInstanceUID, sliceLocation: f.sliceLocation, imagePositionZ: f.sliceLocation })) },
    } as unknown as LoadedSeries],
    activeSeriesUID: 'series-a',
  });
  useAxialSliceStore.getState().publish(
    { sopInstanceUID: FRAMES[showing].sopInstanceUID, slicePosition: FRAMES[showing].sliceLocation, tolerance: 0.5 },
    FRAMES
  );
}

const contoursNow = () => useStructureStore.getState().structureSets[0].structures[0].contours;

beforeEach(() => {
  UndoRedoManager.clear();
});

describe('clearCurrentSlice @links:SRS-055', () => {
  it('removes only the active structure contours on the slice shown and one undo restores them @testing:T1', () => {
    setup([piece(1), piece(2), piece(2, [1, 3, 3, 1])]);
    const result = clearCurrentSlice();
    expect(result.ok).toBe(true);
    expect(contoursNow().map((c) => c.slicePosition)).toEqual([1]);
    UndoRedoManager.undo();
    expect(contoursNow().filter((c) => c.slicePosition === 2)).toHaveLength(2);
    expect(contoursNow().filter((c) => c.slicePosition === 1)).toHaveLength(1);
  });

  it('changes nothing and says so on a slice without a contour @testing:T2', () => {
    setup([piece(1)]);
    const result = clearCurrentSlice();
    expect(result).toEqual({ ok: false, message: 'PTV has no contour on this slice.' });
    expect(contoursNow()).toHaveLength(1);
    expect(UndoRedoManager.canUndo()).toBe(false);
  });

  it('refuses a locked structure @testing:T3', () => {
    setup([piece(2)], { isLocked: true });
    expect(clearCurrentSlice().ok).toBe(false);
    expect(contoursNow()).toHaveLength(1);
    expect(UndoRedoManager.canUndo()).toBe(false);
  });
});

describe('copyPreviousSlice @links:SRS-056', () => {
  it('copies the nearest earlier slice onto the slice shown in one undoable step @testing:T1 @testing:T6', () => {
    setup([piece(0), piece(1)], {}, 3);
    const result = copyPreviousSlice();
    expect(result.ok).toBe(true);
    const copy = contoursNow().find((c) => c.slicePosition === 3);
    expect(copy?.referencedSOPInstanceUID).toBe('uid-3');
    expect(Array.from(copy!.points.slice(0, 3))).toEqual([0, 0, 3]);
    expect(contoursNow().filter((c) => c.slicePosition === 1)).toHaveLength(1);
    UndoRedoManager.undo();
    expect(contoursNow().map((c) => c.slicePosition)).toEqual([0, 1]);
  });

  it('does not overwrite a slice that already has a contour @testing:T3', () => {
    setup([piece(1), piece(2)], {}, 2);
    const result = copyPreviousSlice();
    expect(result.ok).toBe(false);
    expect(result.message).toContain('Clear the slice first');
    expect(contoursNow()).toHaveLength(2);
    expect(UndoRedoManager.canUndo()).toBe(false);
  });

  it('says so and changes nothing when no earlier slice has a contour @testing:T4', () => {
    setup([piece(4)], {}, 2);
    const result = copyPreviousSlice();
    expect(result).toEqual({ ok: false, message: 'No earlier slice has a PTV contour to copy.' });
    expect(contoursNow()).toHaveLength(1);
  });

  it('refuses a locked structure @testing:T5', () => {
    setup([piece(1)], { isLocked: true }, 2);
    expect(copyPreviousSlice().ok).toBe(false);
    expect(contoursNow()).toHaveLength(1);
    expect(UndoRedoManager.canUndo()).toBe(false);
  });
});

describe('the slice the overlay draws', () => {
  const overlayFinds = () => {
    const { current } = useAxialSliceStore.getState();
    return findContourOnFrame(contoursNow(), current?.sopInstanceUID, current?.slicePosition ?? 0, current?.tolerance ?? 0);
  };

  it('@links:SRS-056 @testing:T8 puts the copy on the frame the overlay renders', () => {
    setup([piece(0), piece(1)], {}, 3);
    expect(copyPreviousSlice().ok).toBe(true);
    expect(overlayFinds()?.referencedSOPInstanceUID).toBe('uid-3');
    expect(contoursNow().filter((c) => c.referencedSOPInstanceUID !== 'uid-3' && c.slicePosition === 3)).toHaveLength(0);
  });

  it('@links:SRS-055 @testing:T4 clears the frame the overlay renders and no other', () => {
    setup([piece(1), piece(2)], {}, 2);
    expect(overlayFinds()?.referencedSOPInstanceUID).toBe('uid-2');
    expect(clearCurrentSlice().ok).toBe(true);
    expect(overlayFinds()).toBeUndefined();
    expect(contoursNow().map((c) => c.referencedSOPInstanceUID)).toEqual(['uid-1']);
  });

  it('@links:SRS-056 @testing:T7 takes the previous image in series order for a feet-first series, not the lower z', () => {
    const frames = [4, 3, 2, 1, 0].map((z, i) => ({ sopInstanceUID: `ff-${i}`, sliceLocation: z }));
    const at = (index: number): ContourSlice => ({
      referencedSOPInstanceUID: frames[index].sopInstanceUID,
      slicePosition: frames[index].sliceLocation,
      points: new Float32Array([0, 0, frames[index].sliceLocation, 4, 0, frames[index].sliceLocation, 4, 4, frames[index].sliceLocation]),
      isClosed: true,
    });
    setup([at(0), at(2)], {}, 3);
    useVolumeStore.setState({
      loadedSeries: [{
        seriesUID: 'series-a',
        volume: { spacing: [1, 1, 1] },
        series: { instances: frames.map((f) => ({ sopInstanceUID: f.sopInstanceUID, sliceLocation: f.sliceLocation, imagePositionZ: f.sliceLocation })) },
      } as unknown as LoadedSeries],
    });
    useAxialSliceStore.getState().publish(
      { sopInstanceUID: 'ff-3', slicePosition: 1, tolerance: 0.5 },
      frames
    );

    expect(copyPreviousSlice().ok).toBe(true);
    const copy = contoursNow().find((c) => c.referencedSOPInstanceUID === 'ff-3');
    // image 2 (z=2) is the previous image in series order; z=0 is not in play
    expect(copy).toBeTruthy();
    expect(Array.from(copy!.points).filter((_, i) => i % 3 === 2).every((z) => z === 1)).toBe(true);
    expect(contoursNow().map((c) => c.referencedSOPInstanceUID).sort()).toEqual(['ff-0', 'ff-2', 'ff-3']);
  });
});

describe('no slice shown @links:SRS-055', () => {
  it('@testing:T4 refuses both actions once the overlay has cleared its published slice', () => {
    setup([piece(1), piece(2)], {}, 2);
    useAxialSliceStore.getState().publish(null, []);
    expect(clearCurrentSlice().ok).toBe(false);
    expect(copyPreviousSlice().ok).toBe(false);
    expect(contoursNow()).toHaveLength(2);
  });
});
