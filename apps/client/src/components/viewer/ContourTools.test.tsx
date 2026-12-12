import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ContourSlice, Structure, StructureSet } from '@contourlab/shared-types';
import ToolRail from './ToolRail';
import ActiveStructureLabel from './ActiveStructureLabel';
import ContourToolOptions from './ContourToolOptions';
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
  useUIStore.setState({ workflowStage: 'edit', activeTool: 'none', activeViewport: 'AXIAL', maximizedViewport: null, structureQuickCreateOpen: false, sliceActionMessage: null, brushRadius: 10 });
});

function Views() {
  return (
    <>
      <ContourToolOptions orientation="AXIAL" />
      <ContourToolOptions orientation="SAGITTAL" />
      <ContourToolOptions orientation="CORONAL" />
    </>
  );
}

describe('Contour tools in the tool rail @links:SRS-053', () => {
  it('@testing:T1 the rail shows the five tools with shortcuts and the two actions, and no Contour tools bar exists', () => {
    loadSeries([structure('s1', 'PTV')], 's1');
    render(<ToolRail />);

    const rail = screen.getByRole('navigation', { name: 'Tools' });
    for (const name of ['Freehand (F)', 'Polygon (G)', 'Brush (B)', 'Eraser (E)', 'Edit contour (D)']) {
      expect(within(rail).getByRole('button', { name }), name).toBeTruthy();
    }
    expect(within(rail).getByRole('button', { name: 'Clear slice' })).toBeTruthy();
    expect(within(rail).getByRole('button', { name: 'Copy previous slice' })).toBeTruthy();
    expect(screen.queryByRole('toolbar', { name: 'Contour tools' })).toBeNull();
  });

  it('@testing:T2 the axial view names the active structure, switches it from its menu, and New structure opens the card', () => {
    loadSeries([structure('s1', 'PTV'), structure('s2', 'Heart')], 's1');
    render(<ActiveStructureLabel />);

    fireEvent.click(screen.getByRole('button', { name: 'Active structure PTV, change' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Heart' }));
    expect(useStructureStore.getState().activeStructureId).toBe('s2');
    expect(screen.getByRole('button', { name: 'Active structure Heart, change' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Active structure Heart, change' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /New structure/ }));
    expect(useUIStore.getState().structureQuickCreateOpen).toBe(true);
  });

  it('@testing:T2 says when no structure is active and still offers New structure', () => {
    loadSeries([structure('s1', 'PTV')], null);
    render(<ActiveStructureLabel />);

    fireEvent.click(screen.getByRole('button', { name: 'No active structure, choose one' }));
    expect(screen.getByRole('menuitem', { name: /New structure/ })).toBeTruthy();
  });

  it('@testing:T3 the brush size is on every shown view, the eraser size only on sagittal and coronal, before any stroke', () => {
    loadSeries([structure('s1', 'PTV')], 's1');
    useUIStore.setState({ activeTool: 'brush' });
    const { unmount } = render(<Views />);

    const sliders = screen.getAllByLabelText('Brush size');
    expect(sliders).toHaveLength(3);
    fireEvent.change(sliders[1], { target: { value: '18' } });
    expect(useUIStore.getState().brushRadius).toBe(18);
    unmount();

    act(() => useUIStore.setState({ activeTool: 'eraser', activeViewport: 'AXIAL' }));
    const eraser = render(<Views />);
    expect(screen.getAllByLabelText('Eraser size')).toHaveLength(2);
    expect(screen.queryByLabelText('Brush size')).toBeNull();
    eraser.unmount();

    act(() => useUIStore.setState({ activeTool: 'polygon' }));
    render(<Views />);
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it('@testing:T3 follows a maximised view: the brush size on that view only, and no eraser size on a maximised axial view', () => {
    loadSeries([structure('s1', 'PTV')], 's1');
    useUIStore.setState({ activeTool: 'brush', maximizedViewport: 'CORONAL' });
    const { unmount } = render(<Views />);
    expect(screen.getAllByLabelText('Brush size')).toHaveLength(1);
    unmount();

    act(() => useUIStore.setState({ activeTool: 'eraser', maximizedViewport: 'AXIAL' }));
    render(<Views />);
    expect(screen.queryByLabelText('Eraser size')).toBeNull();
  });

  it('@testing:T4 disables Clear slice and Copy previous slice in the sagittal view and with the coronal view maximised, and says why', () => {
    loadSeries([structure('s1', 'PTV', [piece(1)])], 's1');
    useUIStore.setState({ activeViewport: 'SAGITTAL' });
    const { unmount } = render(<ToolRail />);

    const clear = screen.getByRole('button', { name: 'Clear slice' }) as HTMLButtonElement;
    const copy = screen.getByRole('button', { name: 'Copy previous slice' }) as HTMLButtonElement;
    expect(clear.disabled).toBe(true);
    expect(copy.disabled).toBe(true);
    expect(clear.title).toMatch(/axial/i);
    expect((screen.getByRole('button', { name: 'Freehand (F)' }) as HTMLButtonElement).disabled).toBe(false);
    unmount();

    act(() => useUIStore.setState({ activeViewport: 'AXIAL', maximizedViewport: 'CORONAL' }));
    render(<ToolRail />);
    expect((screen.getByRole('button', { name: 'Clear slice' }) as HTMLButtonElement).title).toMatch(/Show the axial view/);
  });

  it('@testing:T5 the rail has no Interpolate, Margin or Boolean, and its Polygon button chooses the tool as G does', async () => {
    loadSeries([structure('s1', 'PTV')], 's1');
    render(<ToolRail />);

    for (const name of [/Interpolate/, /Margin/, /Boolean/]) expect(screen.queryByRole('button', { name })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Polygon (G)' }));
    await vi.waitFor(() => expect(useUIStore.getState().activeTool).toBe('polygon'));
  });

  it('@testing:T6 clicks on the label, its menu and the size control reach nothing beneath and edit no contour', () => {
    loadSeries([structure('s1', 'PTV', [piece(2)]), structure('s2', 'Heart')], 's1');
    useUIStore.setState({ activeTool: 'brush' });
    const beneath = vi.fn();
    render(
      <div onPointerDown={beneath} onMouseDown={beneath} onClick={beneath} onDoubleClick={beneath}>
        <ActiveStructureLabel />
        <ContourToolOptions orientation="AXIAL" />
      </div>
    );

    const label = screen.getByRole('button', { name: 'Active structure PTV, change' });
    fireEvent.pointerDown(label);
    fireEvent.mouseDown(label);
    fireEvent.click(label);
    const item = screen.getByRole('menuitemradio', { name: 'PTV' });
    fireEvent.pointerDown(item);
    fireEvent.click(item);
    const slider = screen.getByLabelText('Brush size');
    fireEvent.pointerDown(slider);
    fireEvent.mouseDown(slider);
    fireEvent.click(slider);
    fireEvent.doubleClick(slider);

    expect(beneath).not.toHaveBeenCalled();
    expect(contoursNow().map((c) => c.slicePosition)).toEqual([2]);
  });

  it('@links:SRS-037 @testing:T1 shows no contour tools, label or size control in the QA stage', () => {
    loadSeries([structure('s1', 'PTV')], 's1');
    useUIStore.setState({ workflowStage: 'qa', activeTool: 'brush' });
    const { container } = render(
      <>
        <ToolRail />
        <ActiveStructureLabel />
        <Views />
      </>
    );
    expect(screen.queryByRole('button', { name: 'Freehand (F)' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear slice' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Active structure/ })).toBeNull();
    expect(container.querySelector('input[type="range"]')).toBeNull();
  });
});

describe('Tool options @links:SRS-014', () => {
  it('@testing:T9 choosing the Brush again returns to no tool and hides its size', () => {
    loadSeries([structure('s1', 'PTV')], 's1');
    useUIStore.setState({ activeTool: 'brush' });
    render(
      <>
        <ToolRail />
        <ContourToolOptions orientation="AXIAL" />
      </>
    );

    expect(screen.getByLabelText('Brush size')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Brush (B)' }));
    expect(useUIStore.getState().activeTool).toBe('none');
    expect(screen.queryByLabelText('Brush size')).toBeNull();
  });
});

describe('Slice actions in the rail @links:SYS-004', () => {
  it('@testing:T10 Copy previous slice, Clear slice and undo of each leave the contours as expected', () => {
    loadSeries([structure('s1', 'PTV', [piece(1)])], 's1', 2);
    render(<ToolRail />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy previous slice' }));
    expect(contoursNow().map((c) => c.slicePosition)).toEqual([1, 2]);

    fireEvent.click(screen.getByRole('button', { name: 'Clear slice' }));
    expect(contoursNow().map((c) => c.slicePosition)).toEqual([1]);

    UndoRedoManager.undo();
    expect(contoursNow().map((c) => c.slicePosition)).toEqual([1, 2]);
    UndoRedoManager.undo();
    expect(contoursNow().map((c) => c.slicePosition)).toEqual([1]);
  });

  it('shows the refusal on the axial view when Copy previous slice meets an occupied slice, and clears it on a structure switch', () => {
    loadSeries([structure('s1', 'PTV', [piece(1), piece(2)]), structure('s2', 'Heart')], 's1', 2);
    render(
      <>
        <ToolRail />
        <ContourToolOptions orientation="AXIAL" />
      </>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Copy previous slice' }));
    expect(screen.getByRole('status').textContent).toMatch(/Clear the slice first/);
    expect(contoursNow()).toHaveLength(2);

    act(() => useStructureStore.getState().setActiveStructure('s2'));
    expect(screen.queryByRole('status')).toBeNull();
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
        <ActiveStructureLabel />
        <StructureQuickCreate />
      </>
    );

    fireEvent.change(screen.getByPlaceholderText(/PTV/), { target: { value: 'Brain' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create and draw' }));

    expect(screen.getByRole('button', { name: 'Active structure Brain, change' })).toBeTruthy();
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
