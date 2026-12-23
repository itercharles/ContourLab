import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { ContourSlice, Structure, StructureSet } from '@contourlab/shared-types';
import type { ContourCommand } from '../UndoRedoManager';

// ---------------------------------------------------------------------------
// Mocks — declared before any imports that use them
// ---------------------------------------------------------------------------

const capturedCommands: ContourCommand[] = [];

vi.mock('../UndoRedoManager', () => ({
  UndoRedoManager: {
    push: vi.fn((cmd: ContourCommand) => {
      capturedCommands.push(cmd);
      cmd.execute();
    }),
  },
}));

// Store mock state — shared between the mock factory and the tests
const mockStore = {
  structureSets: [] as StructureSet[],
  structureLoads: [] as Array<{ seriesUID: string }>,
  addContourSlice: vi.fn(),
  updateContourSlice: vi.fn(),
  updateStructure: vi.fn(),
};

vi.mock('../../../core/store/structureStore', () => ({
  useStructureStore: {
    getState: vi.fn(() => mockStore),
  },
}));

// Import *after* mocks are registered
import { ContourEngine } from '../ContourEngine';
import { UndoRedoManager } from '../UndoRedoManager';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeStructure(contours: ContourSlice[] = [], patch: Partial<Structure> = {}): Structure {
  return {
    id: 'struct-1',
    name: 'PTV',
    type: 'PTV',
    color: [0, 0, 255],
    contours,
    isVisible: true,
    isLocked: false,
    volume_cc: 0,
    ...patch,
  };
}

function makeStructureSet(structures: Structure[]): StructureSet {
  return {
    id: 'ss-1',
    label: 'RT Structure Set',
    referencedSeriesUID: '1.2.3',
    structures,
    version: 1,
  };
}

// ---------------------------------------------------------------------------
// Reset between tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  capturedCommands.length = 0;
  vi.clearAllMocks();
  mockStore.structureSets = [];
  mockStore.structureLoads = [];
});

describe('ContourEngine while a structure set is loading @links:SRS-073', () => {
  const contour: ContourSlice = {
    referencedSOPInstanceUID: 'sop-1', slicePosition: 0, points: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0]), isClosed: true,
  };
  const drawn = { points: contour.points, slicePosition: 0, sopInstanceUID: 'sop-1' };

  it('refuses every contour change of that image set and allows them for another @testing:T1', () => {
    mockStore.structureSets = [makeStructureSet([makeStructure([contour])])];
    mockStore.structureLoads = [{ seriesUID: '1.2.3' }];

    expect(ContourEngine.addContour('ss-1', 'struct-1', drawn)).toBe(false);
    expect(ContourEngine.replaceContour('ss-1', 'struct-1', contour, drawn)).toBe(false);
    expect(ContourEngine.addContours('ss-1', 'struct-1', [contour])).toBe(false);
    expect(ContourEngine.replaceContours('ss-1', 'struct-1', [])).toBe(false);
    expect(ContourEngine.deleteContourOnSlice('ss-1', 'struct-1', 0)).toBe(false);
    expect(ContourEngine.copyContoursFromSlice('ss-1', 'struct-1', [contour], { slicePosition: 5, sopInstanceUID: 'sop-5' }))
      .toEqual({ ok: false, reason: 'loading' });
    expect(UndoRedoManager.push).not.toHaveBeenCalled();

    mockStore.structureLoads = [{ seriesUID: 'other-series' }];
    expect(ContourEngine.deleteContourOnSlice('ss-1', 'struct-1', 0)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// addContour
// ---------------------------------------------------------------------------

describe('ContourEngine.addContour @links:SRS-008 @links:SYS-004', () => {
  it('calls addContourSlice when no existing contour at that slicePosition @testing:T1', () => {
    const structure = makeStructure([]); // no existing contours
    const ss = makeStructureSet([structure]);
    mockStore.structureSets = [ss];

    const points = new Float32Array([0,0,5, 1,0,5, 1,1,5, 0,1,5]);
    ContourEngine.addContour('ss-1', 'struct-1', {
      points,
      slicePosition: 5,
      sopInstanceUID: '1.2.3.4',
    });

    expect(mockStore.addContourSlice).toHaveBeenCalledOnce();
    const [calledSetId, calledStructId, calledSlice] = mockStore.addContourSlice.mock.calls[0] as [
      string, string, ContourSlice
    ];
    expect(calledSetId).toBe('ss-1');
    expect(calledStructId).toBe('struct-1');
    expect(calledSlice.slicePosition).toBe(5);
    expect(calledSlice.points).toEqual(points);
    expect(calledSlice.isClosed).toBe(true);
    expect(mockStore.updateContourSlice).not.toHaveBeenCalled();
  });

  it('adds a second contour beside one already on the slice instead of replacing it @testing:T2', () => {
    const existingSlice: ContourSlice = {
      referencedSOPInstanceUID: '9.9.9',
      slicePosition: 5,
      points: new Float32Array([0,0,5, 2,0,5, 2,2,5]),
      isClosed: true,
    };
    const structure = makeStructure([existingSlice]);
    mockStore.structureSets = [makeStructureSet([structure])];

    const newPoints = new Float32Array([10,0,5, 13,0,5, 13,3,5, 10,3,5]);
    ContourEngine.addContour('ss-1', 'struct-1', { points: newPoints, slicePosition: 5, sopInstanceUID: '1.2.3.4' });

    expect(mockStore.addContourSlice).toHaveBeenCalledOnce();
    expect(mockStore.updateContourSlice).not.toHaveBeenCalled();

    // Undo removes only the added contour; the one that was there stays.
    structure.contours = [existingSlice, (mockStore.addContourSlice.mock.calls[0] as [string, string, ContourSlice])[2]];
    capturedCommands[0].undo();
    const patch = mockStore.updateStructure.mock.calls[0][2] as Partial<Structure>;
    expect(patch.contours).toEqual([existingSlice]);
  });

  it('undo of add-new-slice calls updateStructure to filter out the slice @testing:T3', () => {
    const structure = makeStructure([]); // no existing contours
    const ss = makeStructureSet([structure]);
    mockStore.structureSets = [ss];

    ContourEngine.addContour('ss-1', 'struct-1', {
      points: new Float32Array([0,0,5, 1,0,5, 1,1,5]),
      slicePosition: 5,
      sopInstanceUID: '1.2.3.4',
    });

    expect(capturedCommands).toHaveLength(1);

    // Execute undo — note: at undo-time the ss/structure state is re-read from
    // the closure captured at call-time, so we need the structure to still be
    // in mockStore.structureSets for the filter to work.
    capturedCommands[0].undo();

    expect(mockStore.updateStructure).toHaveBeenCalledOnce();
    const [calledSetId, calledStructId, patch] = mockStore.updateStructure.mock.calls[0] as [
      string, string, Partial<Structure>
    ];
    expect(calledSetId).toBe('ss-1');
    expect(calledStructId).toBe('struct-1');
    // The patch must contain a contours array with slicePosition 5 filtered out
    expect(patch.contours).toBeDefined();
    expect(patch.contours!.every((c) => c.slicePosition !== 5)).toBe(true);
  });

  it('does not add or replace contours on a locked structure @testing:T3 @testing:T4', () => {
    const existingSlice: ContourSlice = {
      referencedSOPInstanceUID: '9.9.9',
      slicePosition: 5,
      points: new Float32Array([0,0,5, 2,0,5, 2,2,5]),
      isClosed: true,
    };
    const structure = makeStructure([existingSlice], { isLocked: true });
    const ss = makeStructureSet([structure]);
    mockStore.structureSets = [ss];

    const added = ContourEngine.addContour('ss-1', 'struct-1', {
      points: new Float32Array([0,0,5, 3,0,5, 3,3,5, 0,3,5]),
      slicePosition: 5,
      sopInstanceUID: '1.2.3.4',
    });

    expect(added).toBe(false);
    expect(UndoRedoManager.push).not.toHaveBeenCalled();
    expect(mockStore.addContourSlice).not.toHaveBeenCalled();
    expect(mockStore.updateContourSlice).not.toHaveBeenCalled();
  });
});

describe('ContourEngine.replaceContour (Edit contour) @links:SRS-014', () => {
  it('replaces only the edited contour, keeps the other contour on the slice, and undo restores it', () => {
    const edited: ContourSlice = { referencedSOPInstanceUID: 's', slicePosition: 5, points: new Float32Array([0,0,5, 2,0,5, 2,2,5]), isClosed: true };
    const other: ContourSlice = { referencedSOPInstanceUID: 's', slicePosition: 5, points: new Float32Array([10,0,5, 12,0,5, 12,2,5]), isClosed: true };
    mockStore.structureSets = [makeStructureSet([makeStructure([edited, other])])];

    const moved = new Float32Array([0,0,5, 3,0,5, 3,3,5]);
    expect(ContourEngine.replaceContour('ss-1', 'struct-1', edited, { points: moved, slicePosition: 5, sopInstanceUID: 's' })).toBe(true);
    const after = (mockStore.updateStructure.mock.calls[0][2] as Partial<Structure>).contours!;
    expect(after).toHaveLength(2);
    expect(after[0].points).toBe(moved);
    expect(Array.from(after[1].points)).toEqual(Array.from(other.points));

    capturedCommands[0].undo();
    const restored = (mockStore.updateStructure.mock.calls[1][2] as Partial<Structure>).contours!;
    expect(restored.map((c) => Array.from(c.points))).toEqual([Array.from(edited.points), Array.from(other.points)]);
  });

  it('refuses a locked structure', () => {
    const edited: ContourSlice = { referencedSOPInstanceUID: 's', slicePosition: 5, points: new Float32Array([0,0,5, 2,0,5, 2,2,5]), isClosed: true };
    mockStore.structureSets = [makeStructureSet([makeStructure([edited], { isLocked: true })])];
    expect(ContourEngine.replaceContour('ss-1', 'struct-1', edited, { points: edited.points, slicePosition: 5, sopInstanceUID: 's' })).toBe(false);
    expect(UndoRedoManager.push).not.toHaveBeenCalled();
  });
});

describe('ContourEngine.addContours @links:SRS-014 @links:SYS-004', () => {
  it('adds multiple interpolated contours as one undoable structure update @testing:T5', () => {
    const existingSlice: ContourSlice = {
      referencedSOPInstanceUID: 'sop-0',
      slicePosition: 0,
      points: new Float32Array([0,0,0, 1,0,0, 1,1,0]),
      isClosed: true,
    };
    const structure = makeStructure([existingSlice]);
    const ss = makeStructureSet([structure]);
    mockStore.structureSets = [ss];

    const added = ContourEngine.addContours('ss-1', 'struct-1', [
      {
        referencedSOPInstanceUID: 'sop-5',
        slicePosition: 5,
        points: new Float32Array([0,0,5, 1,0,5, 1,1,5]),
        isClosed: true,
      },
      {
        referencedSOPInstanceUID: 'sop-10',
        slicePosition: 10,
        points: new Float32Array([0,0,10, 1,0,10, 1,1,10]),
        isClosed: true,
      },
    ], 'Interpolate 2 contours');

    expect(added).toBe(true);
    expect(capturedCommands).toHaveLength(1);
    expect(capturedCommands[0].description).toBe('Interpolate 2 contours');
    expect(mockStore.updateStructure).toHaveBeenCalledOnce();
    const [, , patch] = mockStore.updateStructure.mock.calls[0] as [
      string, string, Partial<Structure>
    ];
    expect(patch.contours?.map((contour) => contour.slicePosition)).toEqual([0, 5, 10]);

    mockStore.updateStructure.mockClear();
    capturedCommands[0].undo();
    expect(mockStore.updateStructure).toHaveBeenCalledWith('ss-1', 'struct-1', {
      contours: [expect.objectContaining({ slicePosition: 0 })],
    });
  });

  it('does not add multiple contours on a locked structure @testing:T6', () => {
    const structure = makeStructure([], { isLocked: true });
    const ss = makeStructureSet([structure]);
    mockStore.structureSets = [ss];

    const added = ContourEngine.addContours('ss-1', 'struct-1', [
      {
        referencedSOPInstanceUID: 'sop-5',
        slicePosition: 5,
        points: new Float32Array([0,0,5, 1,0,5, 1,1,5]),
        isClosed: true,
      },
    ]);

    expect(added).toBe(false);
    expect(UndoRedoManager.push).not.toHaveBeenCalled();
    expect(mockStore.updateStructure).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// deleteContourOnSlice
// ---------------------------------------------------------------------------

describe('ContourEngine.deleteContourOnSlice @links:SYS-004', () => {
  it('returns early without pushing to UndoRedoManager when no contour exists', () => {
    const structure = makeStructure([]); // no contours at all
    const ss = makeStructureSet([structure]);
    mockStore.structureSets = [ss];

    ContourEngine.deleteContourOnSlice('ss-1', 'struct-1', 10);

    expect(UndoRedoManager.push).not.toHaveBeenCalled();
    expect(capturedCommands).toHaveLength(0);
  });

  it('pushes a command that calls updateStructure on execute', () => {
    const existingSlice: ContourSlice = {
      referencedSOPInstanceUID: '9.9.9',
      slicePosition: 10,
      points: new Float32Array([0,0,10, 1,0,10, 1,1,10]),
      isClosed: true,
    };
    const structure = makeStructure([existingSlice]);
    const ss = makeStructureSet([structure]);
    mockStore.structureSets = [ss];

    ContourEngine.deleteContourOnSlice('ss-1', 'struct-1', 10);

    expect(capturedCommands).toHaveLength(1);
    // execute() was already called by our mock push; verify updateStructure was called
    expect(mockStore.updateStructure).toHaveBeenCalledOnce();
    const [calledSetId, calledStructId, patch] = mockStore.updateStructure.mock.calls[0] as [
      string, string, Partial<Structure>
    ];
    expect(calledSetId).toBe('ss-1');
    expect(calledStructId).toBe('struct-1');
    // The filtered contours should exclude slicePosition=10
    expect(patch.contours!.every((c) => c.slicePosition !== 10)).toBe(true);
  });

  it("undo of deleteContourOnSlice calls addContourSlice for the removed slice @testing:T4", () => {
    const existingSlice: ContourSlice = {
      referencedSOPInstanceUID: '9.9.9',
      slicePosition: 10,
      points: new Float32Array([0,0,10, 1,0,10, 1,1,10]),
      isClosed: true,
    };
    const structure = makeStructure([existingSlice]);
    const ss = makeStructureSet([structure]);
    mockStore.structureSets = [ss];

    ContourEngine.deleteContourOnSlice('ss-1', 'struct-1', 10);

    expect(capturedCommands).toHaveLength(1);

    // Clear the call record so we can isolate the undo call
    mockStore.addContourSlice.mockClear();

    capturedCommands[0].undo();

    expect(mockStore.addContourSlice).toHaveBeenCalledOnce();
    const [calledSetId, calledStructId, restoredSlice] = mockStore.addContourSlice.mock.calls[0] as [
      string, string, ContourSlice
    ];
    expect(calledSetId).toBe('ss-1');
    expect(calledStructId).toBe('struct-1');
    expect(restoredSlice.slicePosition).toBe(10);
  });

  it('does not delete contours from a locked structure', () => {
    const existingSlice: ContourSlice = {
      referencedSOPInstanceUID: '9.9.9',
      slicePosition: 10,
      points: new Float32Array([0,0,10, 1,0,10, 1,1,10]),
      isClosed: true,
    };
    const structure = makeStructure([existingSlice], { isLocked: true });
    const ss = makeStructureSet([structure]);
    mockStore.structureSets = [ss];

    const deleted = ContourEngine.deleteContourOnSlice('ss-1', 'struct-1', 10);

    expect(deleted).toBe(false);
    expect(UndoRedoManager.push).not.toHaveBeenCalled();
    expect(mockStore.updateStructure).not.toHaveBeenCalled();
  });
});

describe('ContourEngine undo guard @links:SYS-003', () => {
  it('refuses undo or redo of a contour edit once the structure is locked or gone @testing:T4', () => {
    const structure = makeStructure([]);
    mockStore.structureSets = [makeStructureSet([structure])];
    ContourEngine.addContour('ss-1', 'struct-1', {
      points: new Float32Array([0, 0, 5, 1, 0, 5, 1, 1, 5, 0, 1, 5]),
      slicePosition: 5,
      sopInstanceUID: '1.2.3.4',
    });
    const command = capturedCommands[0];

    expect(command.canApply?.()).toBeNull();

    mockStore.structureSets = [makeStructureSet([makeStructure([], { isLocked: true })])];
    expect(command.canApply?.()).toBe('PTV is locked.');

    mockStore.structureSets = [makeStructureSet([])];
    expect(command.canApply?.()).toBe('The structure no longer exists.');
  });
});

// ---------------------------------------------------------------------------
// copyContoursFromSlice
// ---------------------------------------------------------------------------

function sliceAt(z: number, uid: string, xs: number[] = [0, 4, 4, 0]): ContourSlice {
  return {
    referencedSOPInstanceUID: uid,
    slicePosition: z,
    points: new Float32Array([xs[0], 0, z, xs[1], 0, z, xs[2], 4, z, xs[3], 4, z]),
    isClosed: true,
  };
}

describe('ContourEngine.copyContoursFromSlice @links:SRS-056 @links:SYS-004', () => {
  const target = { slicePosition: 12, sopInstanceUID: 'uid-12' };

  function lastExecutedContours(): ContourSlice[] {
    const calls = mockStore.updateStructure.mock.calls;
    return (calls[calls.length - 1] as [string, string, { contours: ContourSlice[] }])[2].contours;
  }

  it('puts every piece on the target slice position and image and leaves the source unchanged @testing:T1', () => {
    const outer = sliceAt(10, 'uid-10');
    const hole = sliceAt(10, 'uid-10', [1, 3, 3, 1]);
    const source = [outer, hole];
    const sourcePoints = source.map((s) => Array.from(s.points));
    mockStore.structureSets = [makeStructureSet([makeStructure([outer, hole])])];

    const result = ContourEngine.copyContoursFromSlice('ss-1', 'struct-1', source, target);

    expect(result).toEqual({ ok: true, copied: 2 });
    const contours = lastExecutedContours();
    const copies = contours.filter((c) => c.slicePosition === 12);
    expect(copies).toHaveLength(2);
    for (const copy of copies) {
      expect(copy.referencedSOPInstanceUID).toBe('uid-12');
      for (let i = 2; i < copy.points.length; i += 3) expect(copy.points[i]).toBe(12);
      expect(source.some((s) => s.points === copy.points)).toBe(false);
    }
    expect(Array.from(copies[0].points.slice(0, 2))).toEqual([0, 0]);
    expect(source.map((s) => Array.from(s.points))).toEqual(sourcePoints);
    expect(contours.filter((c) => c.slicePosition === 10)).toHaveLength(2);
  });

  it('refuses a slice that already has a contour and changes nothing @testing:T3', () => {
    const existing = sliceAt(12, 'uid-12');
    mockStore.structureSets = [makeStructureSet([makeStructure([sliceAt(10, 'uid-10'), existing])])];

    const result = ContourEngine.copyContoursFromSlice('ss-1', 'struct-1', [sliceAt(10, 'uid-10')], target);

    expect(result).toEqual({ ok: false, reason: 'occupied' });
    expect(UndoRedoManager.push).not.toHaveBeenCalled();
    expect(mockStore.updateStructure).not.toHaveBeenCalled();
  });

  it('refuses when there is nothing to copy @testing:T4', () => {
    mockStore.structureSets = [makeStructureSet([makeStructure([])])];
    expect(ContourEngine.copyContoursFromSlice('ss-1', 'struct-1', [], target)).toEqual({ ok: false, reason: 'no-source' });
    expect(UndoRedoManager.push).not.toHaveBeenCalled();
  });

  it('refuses a locked structure before creating an undo command @testing:T5', () => {
    mockStore.structureSets = [makeStructureSet([makeStructure([sliceAt(10, 'uid-10')], { isLocked: true })])];
    const result = ContourEngine.copyContoursFromSlice('ss-1', 'struct-1', [sliceAt(10, 'uid-10')], target);
    expect(result).toEqual({ ok: false, reason: 'locked' });
    expect(UndoRedoManager.push).not.toHaveBeenCalled();
  });

  it('is one undo command whose undo restores the contours as they were @testing:T6', () => {
    const source = sliceAt(10, 'uid-10');
    mockStore.structureSets = [makeStructureSet([makeStructure([source])])];

    ContourEngine.copyContoursFromSlice('ss-1', 'struct-1', [source], target);

    expect(capturedCommands).toHaveLength(1);
    capturedCommands[0].undo();
    const restored = lastExecutedContours();
    expect(restored).toHaveLength(1);
    expect(restored[0].slicePosition).toBe(10);
  });
});
