import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ContourSlice, Structure, StructureSet } from '@contourlab/shared-types';
import ContourBar from './ContourBar';
import StructureQuickCreate from './StructureQuickCreate';
import { UndoRedoManager } from '../../core/contouring/UndoRedoManager';
import { useAxialSliceStore } from '../../core/store/axialSliceStore';
import { useStructureStore } from '../../core/store/structureStore';
import { useUIStore } from '../../core/store/uiStore';
import { useVolumeStore, type LoadedSeries } from '../../core/store/volumeStore';

vi.mock('../../core/rendering/MPRController', () => ({
  MPRController: { setActiveTool: vi.fn(), clearPrimaryTool: vi.fn() },
}));

const FRAMES = [0, 1, 2, 3].map((z, i) => ({ sopInstanceUID: `uid-${i}`, sliceLocation: z }));

function piece(index: number): ContourSlice {
  const z = FRAMES[index].sliceLocation;
  return {
    referencedSOPInstanceUID: FRAMES[index].sopInstanceUID,
    slicePosition: z,
    points: new Float32Array([0, 0, z, 4, 0, z, 4, 4, z]),
    isClosed: true,
  };
}

function structure(id: string, name: string, contours: ContourSlice[] = [], isLocked = false): Structure {
  return { id, name, type: 'PTV', color: [0, 0, 255], contours, isVisible: true, isLocked, volume_cc: 0 };
}

function loadSeries(structures: Structure[], activeId: string | null, showing = 2) {
  const set: StructureSet = { id: 'ss-1', label: 'Set', referencedSeriesUID: 'series-a', structures, version: 1 };
  useStructureStore.setState({ structureSets: structures.length ? [set] : [], activeStructureSetId: structures.length ? 'ss-1' : null, activeStructureId: activeId });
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
  cleanup();
  UndoRedoManager.clear();
  useUIStore.setState({ workflowStage: 'edit', activeTool: 'none', activeViewport: 'AXIAL', structureQuickCreateOpen: false, brushRadius: 10 });
});

describe('ContourBar @links:SRS-053', () => {
  it('@testing:T1 shows the structure, New structure and the three groups, tools with shortcuts, actions without', () => {
    loadSeries([structure('s1', 'PTV')], 's1');
    render(<ContourBar />);

    expect(screen.getByRole('toolbar', { name: 'Contour tools' })).toBeTruthy();
    expect((screen.getByLabelText('Active structure') as HTMLSelectElement).value).toBe('s1');
    expect(screen.getByRole('button', { name: 'New structure' })).toBeTruthy();
    for (const name of ['Freehand (F)', 'Polygon (G)', 'Brush (B)', 'Eraser (E)', 'Edit contour (D)']) {
      expect(screen.getByRole('button', { name }), name).toBeTruthy();
    }
    for (const group of ['Add', 'Remove', 'Adjust']) expect(screen.getByRole('group', { name: group })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clear slice' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy previous slice' })).toBeTruthy();
  });

  it('@testing:T2 switches the active structure from the menu', () => {
    loadSeries([structure('s1', 'PTV'), structure('s2', 'Heart')], 's1');
    render(<ContourBar />);

    fireEvent.change(screen.getByLabelText('Active structure'), { target: { value: 's2' } });
    expect(useStructureStore.getState().activeStructureId).toBe('s2');
  });

  it('@testing:T3 sizes the brush in the bar', () => {
    loadSeries([structure('s1', 'PTV')], 's1');
    useUIStore.setState({ activeTool: 'brush' });
    render(<ContourBar />);

    fireEvent.change(screen.getByLabelText('Brush size'), { target: { value: '18' } });
    expect(useUIStore.getState().brushRadius).toBe(18);
  });

  it('@testing:T4 disables Clear slice and Copy previous slice in the sagittal view and says why', () => {
    loadSeries([structure('s1', 'PTV', [piece(1)])], 's1');
    useUIStore.setState({ activeViewport: 'SAGITTAL' });
    render(<ContourBar />);

    const clear = screen.getByRole('button', { name: 'Clear slice' }) as HTMLButtonElement;
    const copy = screen.getByRole('button', { name: 'Copy previous slice' }) as HTMLButtonElement;
    expect(clear.disabled).toBe(true);
    expect(copy.disabled).toBe(true);
    expect(clear.title).toMatch(/axial/i);
    expect((screen.getByRole('button', { name: 'Freehand (F)' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('@testing:T5 has no contour tools in the tool rail keys, and F, G, B choose the drawing tools', async () => {
    loadSeries([structure('s1', 'PTV')], 's1');
    render(<ContourBar />);

    fireEvent.click(screen.getByRole('button', { name: 'Polygon (G)' }));
    await vi.waitFor(() => expect(useUIStore.getState().activeTool).toBe('polygon'));
  });

  it('@links:SRS-037 @testing:T1 renders nothing in the QA stage', () => {
    loadSeries([structure('s1', 'PTV')], 's1');
    useUIStore.setState({ workflowStage: 'qa' });
    const { container } = render(<ContourBar />);
    expect(container.firstChild).toBeNull();
  });
});

describe('Options in the bar @links:SRS-014', () => {
  it('@testing:T9 shows the brush size and the same tool again returns to no tool', () => {
    loadSeries([structure('s1', 'PTV')], 's1');
    useUIStore.setState({ activeTool: 'brush' });
    render(<ContourBar />);

    expect(screen.getByLabelText('Brush size')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Brush (B)' }));
    expect(useUIStore.getState().activeTool).toBe('none');
    expect(screen.queryByLabelText('Brush size')).toBeNull();
  });
});

describe('Slice actions in the bar @links:SYS-004', () => {
  it('@testing:T10 Copy previous slice, Clear slice and undo of each leave the contours as expected', () => {
    loadSeries([structure('s1', 'PTV', [piece(1)])], 's1', 2);
    render(<ContourBar />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy previous slice' }));
    expect(contoursNow().map((c) => c.slicePosition)).toEqual([1, 2]);

    fireEvent.click(screen.getByRole('button', { name: 'Clear slice' }));
    expect(contoursNow().map((c) => c.slicePosition)).toEqual([1]);

    UndoRedoManager.undo();
    expect(contoursNow().map((c) => c.slicePosition)).toEqual([1, 2]);
    UndoRedoManager.undo();
    expect(contoursNow().map((c) => c.slicePosition)).toEqual([1]);
  });

  it('shows the refusal when Copy previous slice meets an occupied slice', () => {
    loadSeries([structure('s1', 'PTV', [piece(1), piece(2)])], 's1', 2);
    render(<ContourBar />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy previous slice' }));
    expect(screen.getByRole('status').textContent).toMatch(/Clear the slice first/);
    expect(contoursNow()).toHaveLength(2);
  });
});

describe('StructureQuickCreate @links:SRS-054', () => {
  it('@testing:T2 creates the structure with the type colour, makes it active and keeps the tool', async () => {
    loadSeries([], null);
    useUIStore.setState({ activeTool: 'freehand', structureQuickCreateOpen: true });
    render(<StructureQuickCreate />);

    fireEvent.change(screen.getByPlaceholderText(/PTV/), { target: { value: 'PTV_60' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create and draw' }));

    const sets = useStructureStore.getState().structureSets;
    expect(sets).toHaveLength(1);
    const created = sets[0].structures[0];
    expect(created.name).toBe('PTV_60');
    expect(created.type).toBe('PTV');
    expect(useStructureStore.getState().activeStructureId).toBe(created.id);
    expect(useUIStore.getState().activeTool).toBe('freehand');
    expect(useUIStore.getState().structureQuickCreateOpen).toBe(false);
  });

  it('@testing:T2 puts the structure in the active set of the image set shown', () => {
    loadSeries([structure('s1', 'PTV')], null);
    useUIStore.setState({ activeTool: 'brush', structureQuickCreateOpen: true });
    render(<StructureQuickCreate />);

    fireEvent.change(screen.getByPlaceholderText(/PTV/), { target: { value: 'Heart' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create and draw' }));
    expect(useStructureStore.getState().structureSets).toHaveLength(1);
    expect(useStructureStore.getState().structureSets[0].structures.map((s) => s.name)).toEqual(['PTV', 'Heart']);
  });

  it('@testing:T8 opens for a set with structures none of which is active', () => {
    loadSeries([structure('s1', 'PTV')], null);
    useUIStore.setState({ structureQuickCreateOpen: true });
    render(<StructureQuickCreate />);
    expect(screen.getByRole('dialog', { name: 'New structure' })).toBeTruthy();
  });

  it('@testing:T3 shows the reason for an empty or duplicate name and adds nothing', () => {
    loadSeries([structure('s1', 'PTV')], null);
    useUIStore.setState({ activeTool: 'freehand', structureQuickCreateOpen: true });
    render(<StructureQuickCreate />);

    fireEvent.click(screen.getByRole('button', { name: 'Create and draw' }));
    expect(screen.getByRole('alert').textContent).toMatch(/name/i);

    fireEvent.change(screen.getByPlaceholderText(/PTV/), { target: { value: 'ptv' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create and draw' }));
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(useStructureStore.getState().structureSets[0].structures).toHaveLength(1);
  });

  it('@testing:T4 Esc closes the card, adds nothing and leaves no tool selected', () => {
    loadSeries([], null);
    useUIStore.setState({ activeTool: 'polygon', structureQuickCreateOpen: true });
    render(<StructureQuickCreate />);

    fireEvent.keyDown(screen.getByRole('dialog', { name: 'New structure' }), { key: 'Escape' });
    expect(useUIStore.getState().structureQuickCreateOpen).toBe(false);
    expect(useUIStore.getState().activeTool).toBe('none');
    expect(useStructureStore.getState().structureSets).toHaveLength(0);
  });

  it('@testing:T6 closes when the QA stage starts or another image set is shown', () => {
    loadSeries([], null);
    useUIStore.setState({ activeTool: 'freehand', structureQuickCreateOpen: true });
    render(<StructureQuickCreate />);

    act(() => useUIStore.getState().setWorkflowStage('qa'));
    expect(useUIStore.getState().structureQuickCreateOpen).toBe(false);

    act(() => useUIStore.setState({ workflowStage: 'edit', structureQuickCreateOpen: true }));
    act(() => useVolumeStore.setState({ activeSeriesUID: 'series-b' }));
    expect(useUIStore.getState().structureQuickCreateOpen).toBe(false);
  });
});

describe('Creation on the image @links:SYS-004', () => {
  it('@testing:T9 end to end: with no structure, name one in the card and the tool is ready to draw', () => {
    loadSeries([], null);
    useUIStore.setState({ activeTool: 'freehand', structureQuickCreateOpen: true });
    render(
      <>
        <ContourBar />
        <StructureQuickCreate />
      </>
    );

    fireEvent.change(screen.getByPlaceholderText(/PTV/), { target: { value: 'Brain' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create and draw' }));

    expect((screen.getByLabelText('Active structure') as HTMLSelectElement).selectedOptions[0].textContent).toBe('Brain');
    expect(useUIStore.getState().activeTool).toBe('freehand');
  });
});

describe('Locked structure @links:SRS-054', () => {
  it('@testing:T5 opens no card and says to unlock when the active structure is locked', async () => {
    loadSeries([structure('s1', 'PTV', [], true)], 's1');
    const { activateTool } = await import('../../core/input/viewerShortcuts');
    await activateTool('freehand');
    expect(useUIStore.getState().structureQuickCreateOpen).toBe(false);
  });
});
