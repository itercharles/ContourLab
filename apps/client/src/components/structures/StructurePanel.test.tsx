import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import StructurePanel from './StructurePanel';
import { useStructureStore } from '../../core/store/structureStore';
import { useVolumeStore, type LoadedSeries } from '../../core/store/volumeStore';
import { useUIStore } from '../../core/store/uiStore';
import { useRtstructHistoryStore } from '../../core/store/rtstructHistoryStore';
import { resetQaRuleConfig } from '../../core/qa/qaRuleConfig';
import { StructureSetManager } from '../../core/structures/StructureSetManager';
import { installVolumeRefresh } from '../../core/structures/volumeRefresh';
import { UndoRedoManager, installUndoRedoKeyHandler } from '../../core/contouring/UndoRedoManager';
import WorkspaceContextBar from '../layout/WorkspaceContextBar';
import type { ContourSlice, Structure, StructureSet } from '@contourlab/shared-types';

const mocks = vi.hoisted(() => ({
  checkDraftAgainstRepository: vi.fn(),
  loadStructureDraftForSeries: vi.fn(),
  saveStructureDraftForSeries: vi.fn(),
  scroll: vi.fn(),
  renderViewport: vi.fn(),
  getViewport: vi.fn(() => ({
    getCamera: () => ({ focalPoint: [0, 0, 10] as [number, number, number] }),
    scroll: vi.fn(),
    render: vi.fn(),
  })),
}));

vi.mock('../../core/structures/structureDraftStore', () => ({
  loadStructureDraftForSeries: mocks.loadStructureDraftForSeries,
  saveStructureDraftForSeries: mocks.saveStructureDraftForSeries,
}));

vi.mock('../../core/structures/draftFreshness', () => ({
  checkDraftAgainstRepository: mocks.checkDraftAgainstRepository,
}));

vi.mock('../../core/debug/clientDebugLog', () => ({
  logClientDebug: vi.fn(),
}));

vi.mock('../../core/rendering/ViewportManager', () => ({
  ViewportManager: {
    getRenderingEngine: vi.fn(() => ({
      getViewport: mocks.getViewport,
    })),
  },
}));

function makeLoadedSeries(): LoadedSeries {
  return {
    seriesUID: 'series-1',
    cornerstoneVolumeId: 'volume-1',
    volume: {
      seriesUID: 'series-1',
      dimensions: [1, 1, 1],
      spacing: [1, 1, 1],
      origin: [0, 0, 0],
      directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      pixelData: new Float32Array(0),
      windowCenter: 40,
      windowWidth: 400,
    },
    patient: {
      id: 'patient-1',
      mrn: '123',
      name: { given: 'Ada', family: 'Lovelace' },
      dateOfBirth: '1815-12-10',
      studies: [],
    },
    study: {
      studyInstanceUID: 'study-1',
      studyDate: '2026-04-11',
      series: [],
    },
    series: {
      seriesInstanceUID: 'series-1',
      seriesDescription: 'Thorax CT',
      modality: 'CT',
      instances: [],
    },
  };
}

function makeStructureSet(): StructureSet {
  return {
    id: 'ss-1',
    label: 'Test Set',
    referencedSeriesUID: 'series-1',
    version: 1,
    structures: [
      {
        id: 'structure-1',
        name: 'PTV',
        type: 'PTV',
        color: [0, 0, 255],
        contours: [],
        isVisible: true,
        isLocked: false,
        volume_cc: 1.2,
      },
    ],
  };
}

function makeOtherSeriesStructureSet(): StructureSet {
  return {
    id: 'ss-old',
    label: 'Old Study Set',
    referencedSeriesUID: 'series-old',
    version: 1,
    structures: [
      {
        id: 'old-ptv-1',
        name: 'ptv1',
        type: 'PTV',
        color: [255, 0, 0],
        contours: [],
        isVisible: true,
        isLocked: false,
        volume_cc: 2.1,
      },
      {
        id: 'old-ptv-2',
        name: 'ptv2',
        type: 'PTV',
        color: [255, 128, 0],
        contours: [],
        isVisible: true,
        isLocked: false,
        volume_cc: 3.2,
      },
      {
        id: 'old-oar-1',
        name: 'oar1',
        type: 'OAR',
        color: [0, 255, 0],
        contours: [],
        isVisible: true,
        isLocked: false,
        volume_cc: 4.3,
      },
    ],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  UndoRedoManager.clear();
  resetQaRuleConfig();
  mocks.getViewport.mockReturnValue({
    getCamera: () => ({ focalPoint: [0, 0, 10] as [number, number, number] }),
    scroll: mocks.scroll,
    render: mocks.renderViewport,
  });
  mocks.loadStructureDraftForSeries.mockResolvedValue(null);
  mocks.checkDraftAgainstRepository.mockResolvedValue({ status: 'current' });
  mocks.saveStructureDraftForSeries.mockResolvedValue(undefined);
  useVolumeStore.setState({
    loadedSeries: [makeLoadedSeries()],
    activeSeriesUID: 'series-1',
    isLoading: false,
    loadError: null,
  });
  useUIStore.setState({
    activeTool: 'none',
    activeStructureOperationPanel: null,
    windowLevelPreset: 'softTissue',
    brushSizeMm: 10,
    rightSidebarOpen: true,
    leftSidebarOpen: false,
    crosshairsEnabled: true,
    activeViewport: null,
    workflowStage: 'edit',
    sidePanelTab: 'structures',
  });
  useStructureStore.setState({
    structureSets: [makeStructureSet()],
    activeStructureSetId: 'ss-1',
    activeStructureId: 'structure-1',
    dirtySeriesUIDs: [],
    repositoryDirtySeriesUIDs: [],
  });
  useRtstructHistoryStore.setState({
    instances: [],
    loadRtstructVersion: null,
  });
});

describe('StructurePanel local draft and structure editing interactions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('restoring a local draft against the repository @links:SRS-009', () => {
    const draft = () => ({
      version: 1,
      exportedAt: '2026-10-01T09:00:00.000Z',
      activeStructureSetId: 'ss-1',
      activeStructureId: 'structure-1',
      structureSets: [makeStructureSet()],
    });
    const restoredSets = () => useStructureStore.getState().structureSets.filter((set) => set.referencedSeriesUID === 'series-1');

    beforeEach(() => {
      useStructureStore.setState({ structureSets: [], activeStructureSetId: null, activeStructureId: null });
      mocks.loadStructureDraftForSeries.mockResolvedValue(draft());
    });

    it('restores the draft without asking when the repository has nothing newer @testing:T7', async () => {
      const confirm = vi.spyOn(window, 'confirm');
      render(<StructurePanel />);

      await waitFor(() => expect(restoredSets()).toHaveLength(1));
      expect(confirm).not.toHaveBeenCalled();
      expect(mocks.checkDraftAgainstRepository).toHaveBeenCalledWith('study-1', 'series-1', '2026-10-01T09:00:00.000Z');
    });

    it('asks first when the repository has a newer structure set, and does not restore if the answer is no @testing:T7', async () => {
      mocks.checkDraftAgainstRepository.mockResolvedValue({
        status: 'repository-newer',
        repositorySavedAt: new Date('2026-10-01T10:00:00.000Z'),
        label: 'Colleague set',
      });
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      render(<StructurePanel />);

      await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
      expect(confirm.mock.calls[0][0]).toContain('Colleague set');
      expect(confirm.mock.calls[0][0]).toContain('would replace the newer work');
      await waitFor(() =>
        expect(screen.getByText('Local draft not restored: the repository has a newer structure set. Load it from the repository panel.')).toBeTruthy()
      );
      expect(restoredSets()).toHaveLength(0);
    });

    it('restores the older draft when the user chooses to @testing:T7', async () => {
      mocks.checkDraftAgainstRepository.mockResolvedValue({
        status: 'repository-newer',
        repositorySavedAt: new Date('2026-10-01T10:00:00.000Z'),
        label: 'Colleague set',
      });
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      render(<StructurePanel />);

      await waitFor(() => expect(restoredSets()).toHaveLength(1));
    });

    it('restores the draft without asking when the repository could not be checked @testing:T7', async () => {
      mocks.checkDraftAgainstRepository.mockResolvedValue({ status: 'unchecked', reason: 'offline' });
      const confirm = vi.spyOn(window, 'confirm');
      render(<StructurePanel />);

      await waitFor(() => expect(restoredSets()).toHaveLength(1));
      expect(confirm).not.toHaveBeenCalled();
    });
  });

  it('does not delete a locked structure, and deletes it once unlocked @links:SYS-003 @testing:T4', () => {
    const lockedSet = makeStructureSet();
    lockedSet.structures[0].isLocked = true;
    useStructureStore.setState({ structureSets: [lockedSet] });

    render(<StructurePanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete PTV' }));
    expect(useStructureStore.getState().structureSets[0].structures).toHaveLength(1);
    expect(screen.getByText('PTV is locked. Unlock it to delete it.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Unlock PTV' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete PTV' }));
    expect(useStructureStore.getState().structureSets[0].structures).toHaveLength(0);
  });

  describe('deleting a structure that has contours @links:SYS-003', () => {
    const withContours = () => {
      const set = makeStructureSet();
      set.structures[0].contours = [
        { referencedSOPInstanceUID: 'sop-1', slicePosition: 0, points: new Float32Array(9), isClosed: true },
        { referencedSOPInstanceUID: 'sop-2', slicePosition: 3, points: new Float32Array(9), isClosed: true },
      ];
      useStructureStore.setState({ structureSets: [set] });
    };
    const structures = () => useStructureStore.getState().structureSets[0].structures;

    it('asks first, saying what is lost, and keeps the structure when declined @testing:T5', () => {
      withContours();
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      render(<StructurePanel />);

      fireEvent.click(screen.getByRole('button', { name: 'Delete PTV' }));

      expect(confirm).toHaveBeenCalledTimes(1);
      expect(confirm.mock.calls[0][0]).toContain('PTV');
      expect(confirm.mock.calls[0][0]).toContain('2 contours');
      expect(structures()).toHaveLength(1);
      expect(UndoRedoManager.canUndo()).toBe(false);
      expect(screen.getByText('PTV was not deleted.')).toBeTruthy();
    });

    it('deletes it when confirmed, and the delete can still be undone @testing:T5', () => {
      withContours();
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      render(<StructurePanel />);

      fireEvent.click(screen.getByRole('button', { name: 'Delete PTV' }));
      expect(structures()).toHaveLength(0);

      UndoRedoManager.undo();
      expect(structures()).toHaveLength(1);
      expect(structures()[0].contours).toHaveLength(2);
    });

    it('does not ask for an empty structure, which loses nothing @testing:T5', () => {
      const confirm = vi.spyOn(window, 'confirm');
      render(<StructurePanel />);

      fireEvent.click(screen.getByRole('button', { name: 'Delete PTV' }));

      expect(confirm).not.toHaveBeenCalled();
      expect(structures()).toHaveLength(0);
    });
  });
  it('auto-saves dirty structures to the local browser draft store @links:SRS-009', async () => {
    render(<StructurePanel />);

    await act(async () => {
      useStructureStore.getState().markSeriesDirty('series-1');
      await new Promise((resolve) => window.setTimeout(resolve, 700));
    });

    await waitFor(() => expect(mocks.saveStructureDraftForSeries).toHaveBeenCalledTimes(1));
    expect(mocks.saveStructureDraftForSeries).toHaveBeenCalledWith(
      'series-1',
      expect.any(Array),
      'ss-1',
      'structure-1'
    );
    expect(screen.queryByText('Local draft auto-saved in this browser.')).toBeNull();
  });

  it('hiding a structure keeps what can be undone and redone as it is @links:SRS-007 @testing:T13', () => {
    const structure = () => useStructureStore.getState().structureSets[0].structures[0];
    const pressUndo = () => fireEvent.keyDown(window, { key: 'z', ctrlKey: true, metaKey: true });
    const removeKeys = installUndoRedoKeyHandler();
    render(<StructurePanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Lock PTV' }));
    pressUndo();
    expect([structure().isLocked, UndoRedoManager.canRedo()]).toEqual([false, true]);

    fireEvent.click(screen.getByRole('button', { name: 'Hide PTV' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show PTV' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hide PTV' }));
    expect(UndoRedoManager.canUndo()).toBe(false);
    act(() => { expect(UndoRedoManager.redo()).toEqual({ applied: true }); });
    expect([structure().isLocked, structure().isVisible]).toEqual([true, false]);

    pressUndo();
    expect([structure().isLocked, structure().isVisible]).toEqual([false, false]);
    removeKeys();
  });

  it('hiding a structure stores no draft and leaves the set unchanged, and the next edit is stored with it hidden @links:SRS-009 @testing:T13', async () => {
    const wait = () => act(async () => { await new Promise((resolve) => window.setTimeout(resolve, 700)); });
    render(<><WorkspaceContextBar /><StructurePanel /></>);
    fireEvent.click(screen.getByRole('button', { name: 'Hide PTV' }));
    await wait();
    expect(screen.getByRole('button', { name: 'Show PTV' })).toBeTruthy();
    expect(mocks.saveStructureDraftForSeries).not.toHaveBeenCalled();
    expect(screen.getByText('Synced')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Lock PTV' }));
    await wait();
    expect(screen.getByText('Unsynced')).toBeTruthy();
    const stored = mocks.saveStructureDraftForSeries.mock.lastCall?.[1] as StructureSet[];
    expect(stored[0].structures[0]).toMatchObject({ isLocked: true, isVisible: false });
  });

  it('renames a structure with inline editing on double-click @links:SRS-040', async () => {
    render(<StructurePanel />);

    fireEvent.doubleClick(screen.getByTitle('Double-click to rename'));
    const renameInput = screen
      .getAllByDisplayValue('PTV')
      .find((element) => element.tagName.toLowerCase() === 'input');
    expect(renameInput).toBeTruthy();

    fireEvent.change(renameInput!, {
      target: { value: 'CTV' },
    });
    fireEvent.keyDown(screen.getByDisplayValue('CTV'), { key: 'Enter' });

    await waitFor(() =>
      expect(
        useStructureStore
          .getState()
          .structureSets[0]
          .structures.some((structure) => structure.name === 'CTV')
      ).toBe(true)
    );
  });

  describe('keyboard and input-method access to the structure list @links:SRS-040', () => {
    const startRename = () => {
      fireEvent.doubleClick(screen.getByTitle('Double-click to rename'));
      return screen.getAllByDisplayValue('PTV').find((el) => el.tagName.toLowerCase() === 'input')!;
    };
    const structureNames = () => useStructureStore.getState().structureSets[0].structures.map((s) => s.name);

    it('does not commit or cancel a rename while an input method is composing', () => {
      render(<StructurePanel />);
      const input = startRename();
      fireEvent.change(input, { target: { value: 'CTV' } });

      fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
      fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
      fireEvent.keyDown(input, { key: 'Escape', isComposing: true });

      expect(structureNames()).not.toContain('CTV');
      expect(screen.getByDisplayValue('CTV')).toBeTruthy();
    });

    it('commits the rename on Enter once composition has ended', async () => {
      render(<StructurePanel />);
      const input = startRename();
      fireEvent.change(input, { target: { value: 'CTV' } });
      fireEvent.keyDown(input, { key: 'Enter', isComposing: false });
      await waitFor(() => expect(structureNames()).toContain('CTV'));
    });

    it('names the rename field for assistive technology', () => {
      render(<StructurePanel />);
      startRename();
      expect(screen.getByLabelText('Structure name')).toBeTruthy();
    });

    it('starts a rename from the keyboard with F2 on the focused structure name', () => {
      render(<StructurePanel />);
      const name = screen.getByTitle('Double-click to rename');
      expect(name.tagName.toLowerCase()).toBe('button');
      name.focus();
      fireEvent.keyDown(name, { key: 'F2' });
      expect(screen.getByLabelText('Structure name')).toBeTruthy();
    });

    it('lists the structures and marks the active one with aria-current', () => {
      render(<StructurePanel />);
      const count = useStructureStore.getState().structureSets[0].structures.length;
      expect(screen.getAllByRole('listitem')).toHaveLength(count);
      const current = screen.getAllByTitle('Double-click to rename').filter((el) => el.getAttribute('aria-current') === 'true');
      expect(current).toHaveLength(1);
      expect(current[0].textContent).toBe('PTV');
    });

    it('keeps the show, lock and delete buttons named and reachable by Tab', () => {
      render(<StructurePanel />);
      for (const label of ['Hide PTV', 'Lock PTV', 'Delete PTV']) {
        const button = screen.getByRole('button', { name: label });
        expect(button.getAttribute('tabindex')).not.toBe('-1');
        expect((button as HTMLButtonElement).disabled).toBe(false);
      }
    });
  });

  it('shows active structure details without a redundant structure-set header and edits its color @links:SYS-003', async () => {
    render(<StructurePanel />);

    expect(screen.queryByText('Structure Set')).toBeNull();
    expect(screen.getAllByText('PTV').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Active structure color'), {
      target: { value: '#ff8800' },
    });

    await waitFor(() =>
      expect(useStructureStore.getState().structureSets[0].structures[0].color).toEqual([
        255,
        136,
        0,
      ])
    );
  });

  it('hides structure sets from non-active image series', () => {
    useStructureStore.setState({
      structureSets: [makeOtherSeriesStructureSet(), makeStructureSet()],
      activeStructureSetId: 'ss-1',
      activeStructureId: 'structure-1',
    });

    render(<StructurePanel />);

    expect(screen.queryByText('Test Set')).toBeNull();
    expect(screen.getAllByText('PTV').length).toBeGreaterThan(0);
    expect(screen.queryByText('Old Study Set')).toBeNull();
    expect(screen.queryByText('ptv1')).toBeNull();
    expect(screen.queryByText('ptv2')).toBeNull();
    expect(screen.queryByText('oar1')).toBeNull();
  });

  it('deactivates a stale structure set when the active image set changes', async () => {
    useVolumeStore.setState({
      loadedSeries: [makeLoadedSeries()],
      activeSeriesUID: 'series-1',
    });
    useStructureStore.setState({
      structureSets: [makeOtherSeriesStructureSet(), makeStructureSet()],
      activeStructureSetId: 'ss-old',
      activeStructureId: 'old-ptv-1',
    });

    render(<StructurePanel />);

    await waitFor(() => expect(useStructureStore.getState().activeStructureSetId).toBeNull());
    expect(useStructureStore.getState().activeStructureId).toBeNull();
    expect(screen.queryByLabelText('Active structure color')).toBeNull();
    expect(screen.getByText('No active structure set for this image set.')).toBeTruthy();
  });

  it('does not show a structure set header in the structure list', () => {
    render(<StructurePanel />);

    expect(screen.queryByRole('button', { name: 'Activate structure set Test Set' })).toBeNull();
    expect(screen.queryByText('Test Set')).toBeNull();
    expect(screen.queryByText('ACTIVE')).toBeNull();
  });

  it('adds new structures to the active image-set structure set', async () => {
    useStructureStore.setState({
      structureSets: [makeOtherSeriesStructureSet(), makeStructureSet()],
      activeStructureSetId: 'ss-1',
      activeStructureId: 'structure-1',
    });

    render(<StructurePanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Add structure to Targets' }));
    fireEvent.change(screen.getByPlaceholderText('e.g. PTV, Brainstem…'), {
      target: { value: 'Brainstem' },
    });
    fireEvent.click(screen.getByText('Add'));

    await waitFor(() =>
      expect(
        useStructureStore
          .getState()
          .structureSets
          .find((structureSet) => structureSet.id === 'ss-1')
          ?.structures
          .some((structure) => structure.name === 'Brainstem' && structure.type === 'PTV')
      ).toBe(true)
    );
    expect(
      useStructureStore
        .getState()
        .structureSets
        .find((structureSet) => structureSet.id === 'ss-old')
        ?.structures
        .some((structure) => structure.name === 'Brainstem')
    ).toBe(false);
  });

  it('adds structures with the type implied by the selected category', async () => {
    render(<StructurePanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Add structure to Organs at Risk' }));
    fireEvent.change(screen.getByPlaceholderText('e.g. PTV, Brainstem…'), {
      target: { value: 'Lung_L' },
    });
    fireEvent.click(screen.getByText('Add'));

    await waitFor(() =>
      expect(
        useStructureStore
          .getState()
          .structureSets[0]
          .structures
          .some((structure) => structure.name === 'Lung_L' && structure.type === 'OAR')
      ).toBe(true)
    );
  });

  it('does not repeat editability and sync state in the active structure footer', () => {
    const structureSet = makeStructureSet();
    structureSet.structures[0].isLocked = true;
    useStructureStore.setState({
      structureSets: [structureSet],
      activeStructureSetId: structureSet.id,
      activeStructureId: structureSet.structures[0].id,
      repositoryDirtySeriesUIDs: ['series-1'],
    });

    render(<StructurePanel />);

    expect(screen.queryByText('Locked')).toBeNull();
    expect(screen.queryByText('Unsynced')).toBeNull();
    expect(screen.getByRole('button', { name: 'Unlock PTV' })).toBeTruthy();
  });

  it('shows row lock controls and toggles structure locking inline', async () => {
    render(<StructurePanel />);

    expect(screen.getByRole('button', { name: 'Lock PTV' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lock PTV' }));

    await waitFor(() =>
      expect(useStructureStore.getState().structureSets[0].structures[0].isLocked).toBe(true)
    );
    expect(screen.getByRole('button', { name: 'Unlock PTV' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Unlock PTV' }));
    await waitFor(() =>
      expect(useStructureStore.getState().structureSets[0].structures[0].isLocked).toBe(false)
    );
  });

  it('records structure row edits for toolbar undo and redo @links:SRS-007', async () => {
    render(<StructurePanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Lock PTV' }));
    await waitFor(() =>
      expect(useStructureStore.getState().structureSets[0].structures[0].isLocked).toBe(true)
    );
    expect(UndoRedoManager.canUndo()).toBe(true);

    act(() => {
      UndoRedoManager.undo();
    });
    await waitFor(() =>
      expect(useStructureStore.getState().structureSets[0].structures[0].isLocked).toBe(false)
    );
    expect(UndoRedoManager.canRedo()).toBe(true);

    act(() => {
      UndoRedoManager.redo();
    });
    await waitFor(() =>
      expect(useStructureStore.getState().structureSets[0].structures[0].isLocked).toBe(true)
    );
  });

  it('shows contour review count in the compact active-structure summary @links:SRS-011', () => {
    const structureSet = makeStructureSet();
    structureSet.structures[0].contours = [
      {
        referencedSOPInstanceUID: 'sop-1',
        slicePosition: 10,
        points: new Float32Array([0, 0, 10, 1, 0, 10, 1, 1, 10]),
        isClosed: true,
      },
      {
        referencedSOPInstanceUID: 'sop-2',
        slicePosition: 20,
        points: new Float32Array([0, 0, 20, 1, 0, 20, 1, 1, 20]),
        isClosed: true,
      },
    ];
    useStructureStore.setState({
      structureSets: [structureSet],
      activeStructureSetId: structureSet.id,
      activeStructureId: structureSet.structures[0].id,
    });

    render(<StructurePanel />);

    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('sl')).toBeTruthy();
    expect(screen.queryByText('2 slices')).toBeNull();
  });

  it('shows contour QA warnings for the active structure @links:SRS-013', () => {
    const structureSet = makeStructureSet();
    structureSet.structures[0].contours = [
      {
        referencedSOPInstanceUID: 'sop-1',
        slicePosition: 0,
        points: new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0]),
        isClosed: true,
      },
      {
        referencedSOPInstanceUID: 'sop-2',
        slicePosition: 5,
        points: new Float32Array([0, 0, 5, 40, 0, 5, 40, 40, 5, 0, 40, 5]),
        isClosed: false,
      },
    ];
    useStructureStore.setState({
      structureSets: [structureSet],
      activeStructureSetId: structureSet.id,
      activeStructureId: structureSet.structures[0].id,
    });

    render(<StructurePanel />);

    act(() => useUIStore.getState().setWorkflowStage('qa'));

    expect(screen.getByText('Contour QA')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Warnings' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'All' })).toBeTruthy();
    expect(screen.getByText('Open contour')).toBeTruthy();
    expect(screen.getAllByText('1 hit').length).toBeGreaterThan(0);
    expect(screen.getAllByText('pass').length).toBeGreaterThan(0);
    expect(screen.getByText('Slice gap')).toBeTruthy();
    expect(screen.getByText('Area jump')).toBeTruthy();
    expect(screen.queryByText('Open contour at z=5.0 mm.')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Open contour 1 hit' }));
    expect(screen.getByText('Open contour at z=5.0 mm.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Slice gap 1 hit' }));
    expect(screen.getByText('Gap from z=0.0 to 5.0 mm.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Area jump 1 hit' }));
    expect(screen.getByText('Area jump near z=5.0 mm.')).toBeTruthy();
  });

  it('navigates to a contour QA slice when an expanded issue is selected', async () => {
    const loadedSeries = makeLoadedSeries();
    loadedSeries.series.instances = [
      { sopInstanceUID: 'sop-0', instanceNumber: 1, sliceLocation: 0 },
      { sopInstanceUID: 'sop-10', instanceNumber: 2, sliceLocation: 10 },
      { sopInstanceUID: 'sop-20', instanceNumber: 3, sliceLocation: 20 },
    ];
    const structureSet = makeStructureSet();
    structureSet.structures[0].contours = [
      {
        referencedSOPInstanceUID: 'sop-0',
        slicePosition: 0,
        points: new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0]),
        isClosed: true,
      },
      {
        referencedSOPInstanceUID: 'sop-20',
        slicePosition: 20,
        points: new Float32Array([0, 0, 20, 40, 0, 20, 40, 40, 20, 0, 40, 20]),
        isClosed: true,
      },
    ];
    useVolumeStore.setState({
      loadedSeries: [loadedSeries],
      activeSeriesUID: loadedSeries.seriesUID,
    });
    useStructureStore.setState({
      structureSets: [structureSet],
      activeStructureSetId: structureSet.id,
      activeStructureId: structureSet.structures[0].id,
    });

    render(<StructurePanel />);

    act(() => useUIStore.getState().setWorkflowStage('qa'));
    fireEvent.click(screen.getByRole('button', { name: 'Slice gap 1 hit' }));
    fireEvent.click(screen.getByRole('button', { name: /Slice gap Gap from z=0.0 to 20.0 mm./i }));

    await waitFor(() => expect(mocks.scroll).toHaveBeenCalledWith(1));
    expect(mocks.renderViewport).toHaveBeenCalled();
  });

  it('summarizes RTSS QA separately from contour geometry QA @links:SYS-010', () => {
    const loadedSeries = makeLoadedSeries();
    loadedSeries.series.instances = [
      { sopInstanceUID: 'sop-1', instanceNumber: 1, sliceLocation: 0 },
    ];
    const structureSet = makeStructureSet();
    structureSet.structures[0].contours = [
      {
        referencedSOPInstanceUID: 'sop-1',
        slicePosition: 0,
        points: new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0]),
        isClosed: true,
      },
      {
        referencedSOPInstanceUID: 'sop-2',
        slicePosition: 5,
        points: new Float32Array([0, 0, 5, 40, 0, 5, 40, 40, 5, 0, 40, 5]),
        isClosed: false,
      },
    ];
    structureSet.structures.push({
      id: 'structure-2',
      name: 'ptv',
      type: 'OAR',
      color: [0, 255, 0],
      contours: [],
      isVisible: true,
      isLocked: false,
      volume_cc: 0,
    });
    useVolumeStore.setState({
      loadedSeries: [loadedSeries],
      activeSeriesUID: loadedSeries.seriesUID,
    });
    useStructureStore.setState({
      structureSets: [structureSet],
      activeStructureSetId: structureSet.id,
      activeStructureId: structureSet.structures[0].id,
    });

    render(<StructurePanel />);

    act(() => useUIStore.getState().setWorkflowStage('qa'));

    expect(screen.getByText('RTSS QA')).toBeTruthy();
    expect(screen.getAllByText(/warnings/).length).toBeGreaterThan(0);
    expect(screen.getByText('Duplicate ROI name')).toBeTruthy();
    expect(screen.getAllByText('1 hit').length).toBeGreaterThan(0);
    expect(screen.queryByText('Duplicate ROI name "PTV".')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate ROI name 1 hit' }));
    expect(screen.getByText('Duplicate ROI name "PTV".')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Empty ROI 1 hit' }));
    expect(screen.getByText('ptv: ROI has no contour sequence.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Foreign contour reference 1 hit' }));
    expect(screen.getByText('PTV: contour at z=5.0 mm references an image outside the active image set.')).toBeTruthy();
    expect(screen.queryByText('Open contour at z=5.0 mm.')).toBeNull();
  });

  it('activates a structure and jumps to the RTSS QA issue slice when a structure-set QA item is clicked', async () => {
    const loadedSeries = makeLoadedSeries();
    loadedSeries.series.instances = [
      { sopInstanceUID: 'sop-0', instanceNumber: 1, sliceLocation: 0 },
      { sopInstanceUID: 'sop-10', instanceNumber: 2, sliceLocation: 10 },
      { sopInstanceUID: 'sop-20', instanceNumber: 3, sliceLocation: 20 },
    ];
    const structureSet = makeStructureSet();
    structureSet.structures.push({
      id: 'structure-2',
      name: 'Cord',
      type: 'OAR',
      color: [0, 255, 0],
      contours: [
        {
          referencedSOPInstanceUID: 'sop-outside',
          slicePosition: 20,
          points: new Float32Array([0, 0, 20, 10, 0, 20, 10, 10, 20, 0, 10, 20]),
          isClosed: true,
        },
      ],
      isVisible: true,
      isLocked: false,
      volume_cc: 1,
    });
    useVolumeStore.setState({
      loadedSeries: [loadedSeries],
      activeSeriesUID: loadedSeries.seriesUID,
    });
    useStructureStore.setState({
      structureSets: [structureSet],
      activeStructureSetId: structureSet.id,
      activeStructureId: structureSet.structures[0].id,
    });

    render(<StructurePanel />);

    act(() => useUIStore.getState().setWorkflowStage('qa'));
    fireEvent.click(screen.getByRole('button', { name: 'Foreign contour reference 1 hit' }));
    fireEvent.click(screen.getByRole('button', { name: /Cord.*references an image outside the active image set./ }));

    await waitFor(() => expect(useStructureStore.getState().activeStructureId).toBe('structure-2'));
    expect(mocks.scroll).toHaveBeenCalledWith(1);
    expect(mocks.renderViewport).toHaveBeenCalled();
  });

  it('does not show a current-slice marker in the structure list', () => {
    const loadedSeries = makeLoadedSeries();
    loadedSeries.series.instances = [
      { sopInstanceUID: 'sop-1', instanceNumber: 1, sliceLocation: 10 },
      { sopInstanceUID: 'sop-2', instanceNumber: 2, sliceLocation: 20 },
    ];
    const structureSet = makeStructureSet();
    structureSet.structures[0].contours = [
      {
        referencedSOPInstanceUID: 'sop-1',
        slicePosition: 10,
        points: new Float32Array([0, 0, 10, 1, 0, 10, 1, 1, 10]),
        isClosed: true,
      },
      {
        referencedSOPInstanceUID: 'sop-2',
        slicePosition: 20,
        points: new Float32Array([0, 0, 20, 1, 0, 20, 1, 1, 20]),
        isClosed: true,
      },
    ];
    useVolumeStore.setState({
      loadedSeries: [loadedSeries],
      activeSeriesUID: loadedSeries.seriesUID,
    });
    useStructureStore.setState({
      structureSets: [structureSet],
      activeStructureSetId: structureSet.id,
      activeStructureId: structureSet.structures[0].id,
    });

    render(<StructurePanel />);

    expect(screen.queryByTitle('Contour on current axial slice')).toBeNull();
  });

  it('shows compact structure list quality indicators', () => {
    const structureSet = makeStructureSet();
    structureSet.structures[0].type = 'OAR';
    structureSet.structures[0].isVisible = false;
    structureSet.structures[0].isLocked = true;
    structureSet.structures[0].volume_cc = 12.34;
    structureSet.structures[0].contours = [
      {
        referencedSOPInstanceUID: 'sop-1',
        slicePosition: 10,
        points: new Float32Array([0, 0, 10, 1, 0, 10, 1, 1, 10]),
        isClosed: true,
      },
    ];
    useStructureStore.setState({
      structureSets: [structureSet],
      activeStructureSetId: structureSet.id,
      activeStructureId: structureSet.structures[0].id,
    });

    render(<StructurePanel />);

    expect(screen.queryByText('Type · Vol · Slices')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add structure to Organs at Risk' })).toBeTruthy();
    expect(screen.queryByTitle('Structure type: OAR')).toBeNull();
    expect(screen.getAllByText('12.3 cc').length).toBeGreaterThan(0);
    expect(screen.queryByText('Display')).toBeNull();
    expect(screen.queryByText('Hidden')).toBeNull();
    expect(screen.getByRole('button', { name: 'Show PTV' })).toBeTruthy();
    expect(screen.queryByText('Locked')).toBeNull();
    expect(screen.getByRole('button', { name: 'Unlock PTV' })).toBeTruthy();
  });

  it('opens inline operation panels from the active structure detail section', () => {
    const loadedSeries = makeLoadedSeries();
    loadedSeries.volume.dimensions = [32, 32, 2];
    loadedSeries.volume.pixelData = new Float32Array(32 * 32 * 2);
    loadedSeries.series.instances = [
      { sopInstanceUID: 'sop-0', instanceNumber: 1, sliceLocation: 0 },
      { sopInstanceUID: 'sop-10', instanceNumber: 2, sliceLocation: 10 },
    ];
    useVolumeStore.setState({
      loadedSeries: [loadedSeries],
      activeSeriesUID: loadedSeries.seriesUID,
      isLoading: false,
      loadError: null,
    });

    const structureSet = makeStructureSet();
    structureSet.structures[0].contours = [
      {
        referencedSOPInstanceUID: 'sop-0',
        slicePosition: 0,
        points: new Float32Array([8, 8, 0, 16, 8, 0, 16, 16, 0, 8, 16, 0]),
        isClosed: true,
      },
    ];
    structureSet.structures.push({
      id: 'structure-2',
      name: 'Cord',
      type: 'OAR',
      color: [0, 255, 0],
      contours: [],
      isVisible: true,
      isLocked: false,
      volume_cc: 0.8,
    });
    useStructureStore.setState({
      structureSets: [structureSet],
      activeStructureSetId: structureSet.id,
      activeStructureId: structureSet.structures[0].id,
    });

    const { container } = render(<StructurePanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Margin' }));
    expect(screen.getByText('Create margin structure')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Margin value'), { target: { value: '7' } });
    expect(screen.getByText('+7 mm')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(screen.getByText(/^Created PTV \+7mm\. /)).toBeTruthy();
    expect(useStructureStore.getState().structureSets[0].structures[0].contours).toHaveLength(1);
    act(() => useStructureStore.getState().setActiveStructure(structureSet.structures[0].id));

    fireEvent.click(screen.getByRole('button', { name: 'Interpolate' }));
    expect(screen.getByText('Fill missing slices')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Interpolation gap'), { target: { value: '4' } });
    expect(screen.getByText('4 sl')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Fill missing slices')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Boolean' }));
    expect(screen.getByText('Combine with')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Boolean target structure'), {
      target: { value: 'structure-2' },
    });
    expect(container.textContent).toContain('PTV − Cord');
  });

  it('applies boolean subtract to the active structure @links:SRS-014 @testing:T7', async () => {
    const loadedSeries = makeLoadedSeries();
    loadedSeries.volume.dimensions = [32, 32, 2];
    loadedSeries.volume.pixelData = new Float32Array(32 * 32 * 2);
    loadedSeries.series.instances = [
      { sopInstanceUID: 'sop-0', instanceNumber: 1, sliceLocation: 0 },
      { sopInstanceUID: 'sop-10', instanceNumber: 2, sliceLocation: 10 },
    ];
    useVolumeStore.setState({
      loadedSeries: [loadedSeries],
      activeSeriesUID: loadedSeries.seriesUID,
      isLoading: false,
      loadError: null,
    });

    const structureSet = makeStructureSet();
    structureSet.structures[0].contours = [
      {
        referencedSOPInstanceUID: 'sop-0',
        slicePosition: 0,
        points: new Float32Array([4, 4, 0, 20, 4, 0, 20, 20, 0, 4, 20, 0]),
        isClosed: true,
      },
    ];
    structureSet.structures.push({
      id: 'structure-2',
      name: 'Cord',
      type: 'OAR',
      color: [0, 255, 0],
      contours: [
        {
          referencedSOPInstanceUID: 'sop-0',
          slicePosition: 0,
          points: new Float32Array([10, 10, 0, 16, 10, 0, 16, 16, 0, 10, 16, 0]),
          isClosed: true,
        },
      ],
      isVisible: true,
      isLocked: false,
      volume_cc: 0.8,
    });
    useStructureStore.setState({
      structureSets: [structureSet],
      activeStructureSetId: structureSet.id,
      activeStructureId: structureSet.structures[0].id,
    });

    render(<StructurePanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Boolean' }));
    fireEvent.change(screen.getByLabelText('Boolean target structure'), {
      target: { value: 'structure-2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    // Cord sits inside the active structure, so subtracting it leaves an outer outline and a hole.
    await waitFor(() =>
      expect(useStructureStore.getState().structureSets[0].structures[0].contours).toHaveLength(2)
    );
    expect(
      useStructureStore.getState().structureSets[0].structures[0].contours.every((contour) => contour.points.length > 0)
    ).toBe(true);
    expect(screen.getByText('Subtracted Cord.')).toBeTruthy();
  });

  it('interpolates missing contour slices for the active structure @links:SRS-014', async () => {
    const loadedSeries = makeLoadedSeries();
    // Interpolation works on the image grid, as the boolean and margin operations do.
    loadedSeries.volume.dimensions = [32, 32, 4];
    loadedSeries.volume.pixelData = new Float32Array(32 * 32 * 4);
    loadedSeries.series.instances = [
      { sopInstanceUID: 'sop-0', instanceNumber: 1, sliceLocation: 0 },
      { sopInstanceUID: 'sop-10', instanceNumber: 2, sliceLocation: 10 },
      { sopInstanceUID: 'sop-20', instanceNumber: 3, sliceLocation: 20 },
      { sopInstanceUID: 'sop-30', instanceNumber: 4, sliceLocation: 30 },
    ];
    useVolumeStore.setState({
      loadedSeries: [loadedSeries],
      activeSeriesUID: loadedSeries.seriesUID,
      isLoading: false,
      loadError: null,
    });

    const structureSet = makeStructureSet();
    structureSet.structures[0].contours = [
      {
        referencedSOPInstanceUID: 'sop-0',
        slicePosition: 0,
        points: new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0]),
        isClosed: true,
      },
      {
        referencedSOPInstanceUID: 'sop-30',
        slicePosition: 30,
        points: new Float32Array([0, 0, 30, 20, 0, 30, 20, 20, 30, 0, 20, 30]),
        isClosed: true,
      },
    ];
    useStructureStore.setState({
      structureSets: [structureSet],
      activeStructureSetId: structureSet.id,
      activeStructureId: structureSet.structures[0].id,
    });

    render(<StructurePanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Interpolate' }));
    fireEvent.change(screen.getByLabelText('Interpolation gap'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() =>
      expect(
        useStructureStore.getState().structureSets[0].structures[0].contours.map((contour) => contour.slicePosition)
      ).toEqual([0, 10, 20, 30])
    );
    expect(screen.getByText('Interpolated 2 contour slices.')).toBeTruthy();
  });

  it('says how many slices interpolation left empty @links:SRS-014 @testing:T16', () => {
    const loadedSeries = makeLoadedSeries();
    loadedSeries.volume.dimensions = [48, 48, 8];
    loadedSeries.volume.pixelData = new Float32Array(48 * 48 * 8);
    loadedSeries.series.instances = Array.from({ length: 8 }, (_, i) => ({ sopInstanceUID: `sop-${i * 10}`, instanceNumber: i + 1, sliceLocation: i * 10 }));
    useVolumeStore.setState({ loadedSeries: [loadedSeries], activeSeriesUID: loadedSeries.seriesUID, isLoading: false, loadError: null });
    const square = (z: number, x: number) => ({
      referencedSOPInstanceUID: `sop-${z}`, slicePosition: z, isClosed: true,
      points: new Float32Array([x, 5, z, x + 10, 5, z, x + 10, 15, z, x, 15, z]),
    });
    const structureSet = makeStructureSet();
    structureSet.structures[0].contours = [square(0, 5), square(20, 5), square(70, 5)];
    useStructureStore.setState({ structureSets: [structureSet], activeStructureSetId: structureSet.id, activeStructureId: structureSet.structures[0].id });
    render(<StructurePanel />);
    const interpolate = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Interpolate' }));
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    };

    interpolate();
    expect(
      screen.getByText('Interpolated 1 contour slice. 4 slices are still empty: the gap is longer than the limit, or the outlines around it do not overlap.')
    ).toBeTruthy();
    interpolate();
    expect(screen.getByText(/^No missing contour slices were eligible for interpolation\. 4 slices are still empty:/)).toBeTruthy();
  });

  describe('Margin creates a new structure @links:SRS-014 @testing:T12', () => {
    function setUpMargin(options: { locked?: boolean } = {}): Structure {
      const loadedSeries = makeLoadedSeries();
      loadedSeries.volume.dimensions = [32, 32, 2];
      loadedSeries.volume.pixelData = new Float32Array(32 * 32 * 2);
      loadedSeries.series.instances = [
        { sopInstanceUID: 'sop-0', instanceNumber: 1, sliceLocation: 0 },
        { sopInstanceUID: 'sop-10', instanceNumber: 2, sliceLocation: 10 },
      ];
      useVolumeStore.setState({
        loadedSeries: [loadedSeries],
        activeSeriesUID: loadedSeries.seriesUID,
        isLoading: false,
        loadError: null,
      });

      const structureSet = makeStructureSet();
      const source = structureSet.structures[0];
      source.contours = [
        {
          referencedSOPInstanceUID: 'sop-0',
          slicePosition: 0,
          points: new Float32Array([8, 8, 0, 16, 8, 0, 16, 16, 0, 8, 16, 0]),
          isClosed: true,
        },
      ];
      source.isLocked = options.locked ?? false;
      useStructureStore.setState({
        structureSets: [structureSet],
        activeStructureSetId: structureSet.id,
        activeStructureId: source.id,
        dirtySeriesUIDs: [],
      });
      return source;
    }

    const list = () => useStructureStore.getState().structureSets[0].structures;

    function createMargin(value: string): void {
      fireEvent.click(screen.getByRole('button', { name: 'Margin' }));
      fireEvent.change(screen.getByLabelText('Margin value'), { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    }

    it('adds a +5 mm structure of the source type, active, and leaves the source unchanged', () => {
      const source = setUpMargin();
      const before = Array.from<number>(source.contours[0].points);
      render(<StructurePanel />);

      createMargin('5');

      expect(list()).toHaveLength(2);
      const created = list()[1];
      expect(created.name).toBe(`${source.name} +5mm`);
      expect(created.type).toBe(source.type);
      expect(created.color).not.toEqual(source.color);
      expect(created.isLocked).toBe(false);
      expect(created.contours).toHaveLength(1);
      expect(created.contours[0].points.length).toBeGreaterThan(0);
      expect(created.contours[0].points).not.toBe(source.contours[0].points);
      expect(useStructureStore.getState().activeStructureId).toBe(created.id);
      expect(list()[0].contours[0].points).toEqual(new Float32Array(before));
      expect(list()[0].name).toBe(source.name);
      expect(
        screen.getByText(`Created ${created.name}. No slice was added above or below: the slices are farther apart than the margin.`)
      ).toBeTruthy();
      expect(useStructureStore.getState().dirtySeriesUIDs).toContain('series-1');
    });

    it('says that the margin goes in all directions, and how far it went @testing:T14', () => {
      const source = setUpMargin();
      const series = useVolumeStore.getState().loadedSeries[0];
      series.volume.dimensions = [32, 32, 8];
      series.volume.spacing = [1, 1, 3];
      series.series.instances = Array.from({ length: 8 }, (_, i) => ({ sopInstanceUID: `sop-${i * 3}`, instanceNumber: i + 1, sliceLocation: i * 3 }));
      const drawOn = (...zs: number[]) => {
        useStructureStore.getState().updateStructure(useStructureStore.getState().structureSets[0].id, source.id, {
          contours: zs.map((z) => ({
            referencedSOPInstanceUID: `sop-${z}`, slicePosition: z, isClosed: true,
            points: new Float32Array([8, 8, z, 20, 8, z, 20, 20, z, 8, 20, z]),
          })),
        });
      };
      drawOn(9, 12, 15);
      render(<StructurePanel />);

      fireEvent.click(screen.getByRole('button', { name: 'Margin' }));
      expect(screen.getByText('In all directions, also above and below')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Margin' }));
      createMargin('5');
      expect(list()[1].contours.map((contour) => contour.slicePosition)).toEqual([6, 9, 12, 15, 18]);
      expect(screen.getByText(/2 slices added\.$/)).toBeTruthy();

      act(() => useStructureStore.setState({ activeStructureId: source.id }));
      createMargin('-5');
      expect(screen.getByText(/2 slices removed\.$/)).toBeTruthy();

      act(() => {
        drawOn(0, 6);
        useStructureStore.setState({ activeStructureId: source.id });
      });
      createMargin('3');
      expect(
        screen.getByText(/2 slices added\. It is cut off where the images end\. 1 slice between the drawn ones had no contour and counted as empty\.$/)
      ).toBeTruthy();
    });

    it('computes the new structure volume from its own contours', () => {
      const source = setUpMargin();
      source.volume_cc = 999;
      const uninstall = installVolumeRefresh();
      try {
        render(<StructurePanel />);
        createMargin('5');

        const created = list()[1];
        expect(created.volume_cc).toBeGreaterThan(0);
        expect(created.volume_cc).not.toBe(999);
      } finally {
        uninstall();
      }
    });

    it('creates a −2 mm structure and works from a locked source, with an unlocked result', () => {
      const before = setUpMargin({ locked: true }).contours.map((c) => ({ ...c, points: new Float32Array(c.points) }));
      render(<StructurePanel />);

      createMargin('-2');

      expect(list()).toHaveLength(2);
      expect(list()[1].name).toMatch(/ -2mm$/);
      expect(list()[1].isLocked).toBe(false);
      expect(list()[0].isLocked).toBe(true);
      expect(list()[0].contours).toEqual(before);
    });

    it('adds nothing and says so for a 0 mm margin', () => {
      setUpMargin();
      render(<StructurePanel />);

      createMargin('0');

      expect(list()).toHaveLength(1);
      expect(screen.getByText('Choose a margin other than 0 mm.')).toBeTruthy();
      expect(screen.getByLabelText('Margin value')).toBeTruthy();
    });

    it('adds nothing and says so when the contraction leaves no contour', () => {
      setUpMargin();
      render(<StructurePanel />);

      createMargin('-10');

      expect(list()).toHaveLength(1);
      expect(screen.getByText(/leaves no contour/)).toBeTruthy();
      expect(screen.getByLabelText('Margin value')).toBeTruthy();
    });

    it('gives a numbered name when the margin name is taken', () => {
      const source = setUpMargin();
      render(<StructurePanel />);

      createMargin('5');
      act(() => useStructureStore.getState().setActiveStructure(source.id));
      createMargin('5');

      expect(list().map((structure) => structure.name)).toEqual([
        source.name,
        `${source.name} +5mm`,
        `${source.name} +5mm 2`,
      ]);
    });

    it('undo removes the new structure and redo puts the same one back', () => {
      setUpMargin();
      render(<StructurePanel />);
      createMargin('5');
      const createdId = list()[1].id;

      expect(UndoRedoManager.undo()).toEqual({ applied: true });
      expect(list()).toHaveLength(1);

      expect(UndoRedoManager.redo()).toEqual({ applied: true });
      expect(list()).toHaveLength(2);
      expect(list()[1].id).toBe(createdId);
    });

    it('refuses to undo once the new structure has been locked', () => {
      setUpMargin();
      render(<StructurePanel />);
      createMargin('5');
      const createdId = list()[1].id;
      act(() => useStructureStore.getState().updateStructure('ss-1', createdId, { isLocked: true }));

      const locked = UndoRedoManager.undo();
      expect(locked.applied).toBe(false);
      expect(locked.reason).toContain('is locked');
      expect(list()).toHaveLength(2);
    });

    it('refuses to undo once the new structure has been deleted', () => {
      setUpMargin();
      render(<StructurePanel />);
      createMargin('5');
      act(() => useStructureStore.getState().deleteStructure('ss-1', list()[1].id));

      const deleted = UndoRedoManager.undo();
      expect(deleted.applied).toBe(false);
      expect(deleted.reason).toBe('The structure no longer exists.');
    });

    it('refuses to redo when the structure name has been taken since', () => {
      setUpMargin();
      render(<StructurePanel />);
      createMargin('5');
      const name = list()[1].name;
      UndoRedoManager.undo();
      act(() =>
        useStructureStore.getState().addStructure('ss-1', {
          id: 'taken',
          name: name.toLowerCase(),
          type: 'OAR',
          color: [1, 2, 3],
          contours: [],
          isVisible: true,
          isLocked: false,
          volume_cc: 0,
        })
      );

      const result = UndoRedoManager.redo();

      expect(result.applied).toBe(false);
      expect(result.reason).toContain('already exists');
      expect(list()).toHaveLength(2);
    });

    it('reports a failure instead of throwing when the source structure is gone', () => {
      setUpMargin();
      render(<StructurePanel />);
      fireEvent.click(screen.getByRole('button', { name: 'Margin' }));
      fireEvent.change(screen.getByLabelText('Margin value'), { target: { value: '5' } });
      const spy = vi
        .spyOn(StructureSetManager, 'createStructureFromContours')
        .mockImplementation(() => {
          throw new Error('Structure not found.');
        });
      try {
        fireEvent.click(screen.getByRole('button', { name: 'Create' }));
      } finally {
        spy.mockRestore();
      }

      expect(list()).toHaveLength(1);
      expect(screen.getByText('Unable to create the margin structure.')).toBeTruthy();
    });
  });

  it('shows the active structure set source when it came from repository RTSTRUCT @links:SRS-047 @testing:T5', () => {
    const structureSet = makeStructureSet();
    structureSet.source = {
      type: 'rtstruct',
      label: 'RTSTRUCT Thorax CT',
      sopInstanceUID: '1.2.3.4.5',
      studyInstanceUID: 'study-1',
      seriesInstanceUID: 'rtss-series-1',
      importedAt: '2026-04-12T07:00:00.000Z',
    };
    useStructureStore.setState({
      structureSets: [structureSet],
      activeStructureSetId: structureSet.id,
      activeStructureId: structureSet.structures[0].id,
      dirtySeriesUIDs: [],
      repositoryDirtySeriesUIDs: [],
    });

    render(<StructurePanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Audit' }));

    expect(screen.getByText('RTSS')).toBeTruthy();
    expect(useUIStore.getState().workflowStage).toBe('edit');
    expect(screen.getByText('RTSTRUCT Thorax CT')).toBeTruthy();
    expect(screen.getByText('…5')).toBeTruthy();
    expect(screen.getByText('Imported')).toBeTruthy();
    expect(screen.getByText('Imported').nextElementSibling?.textContent).toContain('2026');
  });

  it('shows an empty RTSTRUCT history state when no predecessor chain is recorded @links:SRS-033 @testing:T3', () => {
    const structureSet = makeStructureSet();
    structureSet.source = {
      type: 'rtstruct',
      label: 'RTSTRUCT Thorax CT',
      sopClassUID: '1.2.840.10008.5.1.4.1.1.481.3',
      sopInstanceUID: 'rtss-1',
      studyInstanceUID: 'study-1',
      seriesInstanceUID: 'rtss-series-1',
    };
    useStructureStore.setState({
      structureSets: [structureSet],
      activeStructureSetId: structureSet.id,
      activeStructureId: structureSet.structures[0].id,
    });
    useRtstructHistoryStore.setState({
      instances: [{
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'rtss-series-1',
        sopClassUID: '1.2.840.10008.5.1.4.1.1.481.3',
        sopInstanceUID: 'rtss-1',
        seriesDescription: 'RTSTRUCT Thorax CT',
        seriesDate: '20260411',
        seriesTime: '100000',
        structureSetLabel: 'RTSS',
        structureSetName: 'RTSTRUCT Thorax CT',
        structureSetDescription: '',
        structureSetDate: '20260411',
        structureSetTime: '100000',
        referencedSeriesInstanceUIDs: ['series-1'],
      }],
      loadRtstructVersion: vi.fn(),
    });

    render(<StructurePanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Audit' }));

    expect(screen.getByText('No recorded predecessor history for this structure set.')).toBeTruthy();
  });

  it('shows predecessor history and requests loading a historical RTSTRUCT version @links:SRS-033 @testing:T3', () => {
    const loadRtstructVersion = vi.fn();
    const structureSet = makeStructureSet();
    structureSet.source = {
      type: 'rtstruct',
      label: 'RTSTRUCT Thorax CT',
      sopClassUID: '1.2.840.10008.5.1.4.1.1.481.3',
      sopInstanceUID: 'rtss-2',
      studyInstanceUID: 'study-1',
      seriesInstanceUID: 'rtss-series-2',
    };
    useStructureStore.setState({
      structureSets: [structureSet],
      activeStructureSetId: structureSet.id,
      activeStructureId: structureSet.structures[0].id,
    });
    useRtstructHistoryStore.setState({
      instances: [
        {
          studyInstanceUID: 'study-1',
          seriesInstanceUID: 'rtss-series-2',
          sopClassUID: '1.2.840.10008.5.1.4.1.1.481.3',
          sopInstanceUID: 'rtss-2',
          seriesDescription: 'RTSTRUCT Thorax CT',
          seriesDate: '20260412',
          seriesTime: '100000',
          structureSetLabel: 'RTSS',
          structureSetName: 'RTSTRUCT Thorax CT',
          structureSetDescription: '',
          structureSetDate: '20260412',
          structureSetTime: '100000',
          predecessorSopClassUID: '1.2.840.10008.5.1.4.1.1.481.3',
          predecessorSopInstanceUID: 'rtss-1',
          approvalStatus: 'UNAPPROVED',
          referencedSeriesInstanceUIDs: ['series-1'],
        },
        {
          studyInstanceUID: 'study-1',
          seriesInstanceUID: 'rtss-series-1',
          sopClassUID: '1.2.840.10008.5.1.4.1.1.481.3',
          sopInstanceUID: 'rtss-1',
          seriesDescription: 'RTSTRUCT Thorax CT',
          seriesDate: '20260411',
          seriesTime: '100000',
          structureSetLabel: 'RTSS',
          structureSetName: 'RTSTRUCT Thorax CT',
          structureSetDescription: '',
          structureSetDate: '20260411',
          structureSetTime: '100000',
          approvalStatus: 'APPROVED',
          reviewerName: 'Reviewer^One',
          referencedSeriesInstanceUIDs: ['series-1'],
        },
      ],
      loadRtstructVersion,
    });

    render(<StructurePanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Audit' }));
    expect(screen.getByText('APPROVED · Reviewer^One')).toBeTruthy();
    fireEvent.click(screen.getByTitle('Load RTSTRUCT Thorax CT'));

    expect(loadRtstructVersion).toHaveBeenCalledWith('rtss-1');
  });

  it('edits the active structure type', async () => {
    render(<StructurePanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit active structure type' }));
    fireEvent.change(screen.getByLabelText('Active structure type'), {
      target: { value: 'OAR' },
    });

    await waitFor(() =>
      expect(useStructureStore.getState().structureSets[0].structures[0].type).toBe('OAR')
    );
  });

  it('shows a validation message when adding a duplicate structure name', async () => {
    render(<StructurePanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Add structure to Targets' }));
    fireEvent.change(screen.getByPlaceholderText('e.g. PTV, Brainstem…'), {
      target: { value: 'ptv' },
    });
    fireEvent.click(screen.getByText('Add'));

    expect(await screen.findByText('Structure "ptv" already exists in this structure set.')).toBeTruthy();
  });
});

describe('StructurePanel tab navigation driven by uiStore', () => {
  it('has no stage tabs: the toolbar stepper alone chooses the stage view, and no ⋯ button', () => {
    render(<StructurePanel />);

    for (const name of ['Structures', 'QA', 'Review']) {
      expect(screen.queryByRole('button', { name }), name).toBeNull();
    }
    expect(screen.getByRole('heading', { level: 2, name: 'Structures' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '⋯' })).toBeNull();
    expect(screen.queryByTitle('More operations (not yet implemented)')).toBeNull();
  });

  it('the Audit toggle shows the audit view and switches back to the stage view', () => {
    render(<StructurePanel />);
    const audit = screen.getByRole('button', { name: 'Audit' });
    expect(audit.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(audit);
    expect(useUIStore.getState().sidePanelTab).toBe('audit');
    expect(screen.getByRole('button', { name: 'Audit' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Audit' }));
    expect(useUIStore.getState().sidePanelTab).toBe('structures');
  });

  it('the Plan stage shows the structure list, without what needs Undo or draws contours @links:SRS-037 @testing:T1', () => {
    act(() => useUIStore.getState().setWorkflowStage('plan'));
    render(<StructurePanel />);

    expect(screen.getByText('Targets')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Hide PTV' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Lock PTV' })).toBeTruthy();
    for (const name of [/^Add structure/, /^Duplicate/, /^Delete/, 'Margin', 'Interpolate', 'Boolean']) {
      expect(screen.queryByRole('button', { name }), String(name)).toBeNull();
    }
    act(() => useUIStore.getState().setWorkflowStage('edit'));
    expect(screen.getAllByRole('button', { name: /^Add structure/ }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Delete PTV' })).toBeTruthy();
  });

  it('no stage offers to approve or sign @links:SRS-078 @testing:T6', () => {
    render(<StructurePanel />);
    for (const stage of ['edit', 'qa', 'plan'] as const) {
      act(() => useUIStore.getState().setWorkflowStage(stage));
      expect(screen.queryByRole('button', { name: /approve|sign/i }), stage).toBeNull();
    }
  });

  it('Audit tab shows both the RTSTRUCT history section and DICOM metadata section', () => {
    const structureSet = makeStructureSet();
    structureSet.source = {
      type: 'rtstruct',
      label: 'RTSTRUCT Thorax CT',
      sopClassUID: '1.2.840.10008.5.1.4.1.1.481.3',
      sopInstanceUID: 'rtss-sop-1',
      studyInstanceUID: 'study-1',
      seriesInstanceUID: 'rtss-series-1',
      importedAt: '2026-04-11T10:00:00Z',
    };
    useStructureStore.setState({
      structureSets: [structureSet],
      activeStructureSetId: structureSet.id,
      activeStructureId: structureSet.structures[0].id,
    });

    render(<StructurePanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Audit' }));

    expect(screen.getByText('RTSTRUCT History')).toBeTruthy();
    expect(screen.getByText('DICOM Metadata')).toBeTruthy();
    expect(screen.getByText('Structure Set')).toBeTruthy();
  });

  it('CR-025 a structure set saved with the removed ai-draft source type still opens as a generic set', () => {
    const legacy = {
      ...makeStructureSet(),
      source: { type: 'ai-draft', label: 'AI draft', modelDisplayName: 'Old model' },
    } as unknown as StructureSet;
    useStructureStore.setState({ structureSets: [legacy], activeStructureSetId: 'ss-1' });

    render(<StructurePanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Audit' }));

    expect(screen.getByText('DICOM Metadata')).toBeTruthy();
    expect(screen.getByText('SET')).toBeTruthy();
  });

  it('the panel tab shown corresponds to sidePanelTab in the store', () => {
    useUIStore.setState({ workflowStage: 'qa' });

    render(<StructurePanel />);

    expect(screen.getByText('Contour QA')).toBeTruthy();
    expect(screen.queryByText('Targets')).toBeNull();
  });

  it('external store update (e.g. stepper click) switches the visible tab', () => {
    render(<StructurePanel />);

    expect(screen.getByText('Targets')).toBeTruthy();

    act(() => {
      useUIStore.getState().setWorkflowStage('qa');
    });

    expect(screen.queryByText('Targets')).toBeNull();
  });
});

describe('StructurePanel QA stage gating', () => {
  it('@links:SRS-037 @testing:T1 omits the margin, interpolate and boolean controls in QA and shows them in Edit', () => {
    useUIStore.setState({ workflowStage: 'qa', sidePanelTab: 'structures', activeStructureOperationPanel: 'margin' });
    const { unmount } = render(<StructurePanel />);

    expect(screen.queryByRole('button', { name: 'Margin' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Interpolate' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Boolean' })).toBeNull();
    expect(screen.queryByText('Create margin structure')).toBeNull();
    unmount();

    useUIStore.setState({ workflowStage: 'edit', activeStructureOperationPanel: null });
    render(<StructurePanel />);
    expect(screen.getByRole('button', { name: 'Margin' })).toBeTruthy();
  });
});

describe('duplicating and renaming structures in the structure panel', () => {
  const structures = () => useStructureStore.getState().structureSets[0].structures;
  const withContours = () => {
    const set = makeStructureSet();
    set.structures[0].contours = [
      { referencedSOPInstanceUID: 'sop-1', slicePosition: 0, points: new Float32Array([0, 0, 0, 4, 0, 0, 4, 4, 0]), isClosed: true },
      { referencedSOPInstanceUID: 'sop-2', slicePosition: 3, points: new Float32Array([0, 0, 3, 4, 0, 3, 4, 4, 3]), isClosed: true },
    ];
    useStructureStore.setState({ structureSets: [set] });
  };
  const rename = (from: string, to: string) => {
    fireEvent.doubleClick(screen.getAllByTitle('Double-click to rename').find((el) => el.textContent === from)!);
    const input = screen.getAllByDisplayValue(from).find((el) => el.tagName.toLowerCase() === 'input')!;
    fireEvent.change(input, { target: { value: to } });
    fireEvent.keyDown(screen.getByDisplayValue(to), { key: 'Enter' });
  };

  describe('Duplicate @links:SRS-039', () => {
    it('adds the copy, makes it active, says so, and marks the series unsaved @testing:T1 @testing:T5', () => {
      withContours();
      render(<StructurePanel />);

      fireEvent.click(screen.getByRole('button', { name: 'Duplicate PTV' }));

      expect(structures().map((structure) => structure.name)).toEqual(['PTV', 'PTV_copy']);
      expect(structures()[1].contours).toHaveLength(2);
      expect(useStructureStore.getState().activeStructureId).toBe(structures()[1].id);
      expect(screen.getByText('Duplicated PTV as PTV_copy.')).toBeTruthy();
      expect(useStructureStore.getState().dirtySeriesUIDs).toContain('series-1');
    });

    it('undo removes the copy and redo puts the same copy back @testing:T4', () => {
      withContours();
      render(<StructurePanel />);
      fireEvent.click(screen.getByRole('button', { name: 'Duplicate PTV' }));
      const copyId = structures()[1].id;

      expect(UndoRedoManager.undo()).toEqual({ applied: true });
      expect(structures().map((structure) => structure.name)).toEqual(['PTV']);

      expect(UndoRedoManager.redo()).toEqual({ applied: true });
      expect(structures().map((structure) => structure.name)).toEqual(['PTV', 'PTV_copy']);
      expect(structures()[1].id).toBe(copyId);
      expect(structures()[1].contours).toHaveLength(2);
    });

    it('refuses to undo once the copy has been locked, and says why @testing:T4', () => {
      render(<StructurePanel />);
      fireEvent.click(screen.getByRole('button', { name: 'Duplicate PTV' }));
      const copyId = structures()[1].id;
      useStructureStore.getState().updateStructure('ss-1', copyId, { isLocked: true });

      const result = UndoRedoManager.undo();

      expect(result.applied).toBe(false);
      expect(result.reason).toContain('PTV_copy is locked');
      expect(structures()).toHaveLength(2);
    });

    it('refuses to undo once the copy has been deleted, and says why @testing:T4', () => {
      render(<StructurePanel />);
      fireEvent.click(screen.getByRole('button', { name: 'Duplicate PTV' }));
      useStructureStore.getState().deleteStructure('ss-1', structures()[1].id);

      const result = UndoRedoManager.undo();

      expect(result.applied).toBe(false);
      expect(result.reason).toBe('The structure no longer exists.');
    });

    it('refuses to redo when the copy name has been taken since @testing:T4', () => {
      render(<StructurePanel />);
      fireEvent.click(screen.getByRole('button', { name: 'Duplicate PTV' }));
      UndoRedoManager.undo();
      useStructureStore.getState().addStructure('ss-1', {
        id: 'taken',
        name: 'ptv_copy',
        type: 'OAR',
        color: [1, 2, 3],
        contours: [],
        isVisible: true,
        isLocked: false,
        volume_cc: 0,
      });

      const result = UndoRedoManager.redo();

      expect(result.applied).toBe(false);
      expect(result.reason).toContain('already exists');
      expect(structures()).toHaveLength(2);
    });

    it('is offered in the edit stage and withheld in the QA stage @testing:T6', () => {
      const { unmount } = render(<StructurePanel />);
      expect(screen.queryByRole('button', { name: 'Duplicate PTV' })).toBeTruthy();
      unmount();

      useUIStore.setState({ workflowStage: 'qa', sidePanelTab: 'structures' });
      render(<StructurePanel />);
      expect(screen.queryByRole('button', { name: 'Duplicate PTV' })).toBeNull();
    });
  });

  describe('Rename @links:SRS-040', () => {
    it('keeps the type the user set, and undo restores the name only @testing:T4', () => {
      const set = makeStructureSet();
      set.structures[0].type = 'AVOIDANCE';
      useStructureStore.setState({ structureSets: [set] });
      render(<StructurePanel />);

      rename('PTV', 'Liver');
      expect(structures()[0].name).toBe('Liver');
      expect(structures()[0].type).toBe('AVOIDANCE');

      expect(UndoRedoManager.undo()).toEqual({ applied: true });
      expect(structures()[0].name).toBe('PTV');
      expect(structures()[0].type).toBe('AVOIDANCE');

      expect(UndoRedoManager.redo()).toEqual({ applied: true });
      expect(structures()[0].name).toBe('Liver');
      expect(structures()[0].type).toBe('AVOIDANCE');
    });

    it('marks the series unsaved @testing:T5', () => {
      render(<StructurePanel />);

      rename('PTV', 'PTV_Boost');

      expect(useStructureStore.getState().dirtySeriesUIDs).toContain('series-1');
    });

    it('refuses a name another structure already has and leaves the structure unchanged @testing:T2', () => {
      const set = makeStructureSet();
      set.structures.push({ ...set.structures[0], id: 'structure-2', name: 'CTV', type: 'CTV' });
      useStructureStore.setState({ structureSets: [set] });
      render(<StructurePanel />);

      rename('PTV', 'ctv');

      expect(structures()[0].name).toBe('PTV');
      expect(screen.getByText(/already exists/)).toBeTruthy();
      expect(UndoRedoManager.canUndo()).toBe(false);
    });
  });
});

describe('extent of the active structure in the structure panel', () => {
  const square = (z: number, x0: number, side: number): ContourSlice => ({
    referencedSOPInstanceUID: `sop-${z}`,
    slicePosition: z,
    points: new Float32Array([x0, 0, z, x0 + side, 0, z, x0 + side, side, z, x0, side, z]),
    isClosed: true,
  });

  function setActive(contours: ContourSlice[]) {
    const set = makeStructureSet();
    set.structures[0].contours = contours;
    useStructureStore.setState({
      structureSets: [set],
      activeStructureSetId: set.id,
      activeStructureId: set.structures[0].id,
    });
  }

  it('@links:SRS-044 @testing:T4 shows the extent beside the volume and again, changed, after a contour is added', () => {
    setActive([square(-10, 0, 20), square(30, 5, 40)]);
    render(<StructurePanel />);
    expect(screen.getByTestId('structure-extent').textContent).toBe('z 30.0 / -10.0 mm (40.0)  x 45.0  y 40.0 mm');

    act(() => {
      useStructureStore.getState().addContourSlice('ss-1', 'structure-1', square(50, 0, 10));
    });
    expect(screen.getByTestId('structure-extent').textContent).toBe('z 50.0 / -10.0 mm (60.0)  x 45.0  y 40.0 mm');
  });

  it('@links:SYS-021 @testing:T1 shows the superior and inferior positions, their distance and the widths', () => {
    setActive([square(-10, 0, 20), square(30, 5, 40)]);
    render(<StructurePanel />);
    expect(screen.getByTestId('structure-extent').textContent).toContain('z 30.0 / -10.0 mm (40.0)');
    expect(screen.getByTestId('structure-extent').textContent).toContain('x 45.0  y 40.0 mm');
  });

  it('@links:SYS-021 @testing:T3 changes the extent with the contours', () => {
    setActive([square(0, 0, 10)]);
    render(<StructurePanel />);
    expect(screen.getByTestId('structure-extent').textContent).toContain('(0.0)');
    act(() => {
      useStructureStore.getState().addContourSlice('ss-1', 'structure-1', square(25, 0, 10));
    });
    expect(screen.getByTestId('structure-extent').textContent).toContain('(25.0)');
  });

  it('@links:SYS-021 @testing:T2 shows no extent for a structure without contours', () => {
    setActive([]);
    render(<StructurePanel />);
    expect(screen.queryByTestId('structure-extent')).toBeNull();
  });

  it('@links:SRS-044 @testing:T5 shows no extent for an active structure with no contours', () => {
    setActive([]);
    render(<StructurePanel />);
    expect(screen.queryByTestId('structure-extent')).toBeNull();
  });

  it('@links:CRS-003 @testing:T2 shows how far the structure reaches along each patient axis', () => {
    setActive([square(-10, 0, 20), square(30, 5, 40)]);
    render(<StructurePanel />);
    expect(screen.getByTestId('structure-extent')).toBeTruthy();
  });
});

describe('a structure with content that cannot be edited @links:SRS-074', () => {
  const structure = () => useStructureStore.getState().structureSets[0].structures[0];
  beforeEach(() => {
    const set = makeStructureSet();
    Object.assign(set.structures[0], {
      name: 'ISO',
      type: 'OAR',
      interpretedType: 'MARKER',
      contours: [],
      volume_cc: 0,
      otherContours: [{ geometricType: 'POINT', points: [1, 2, 3], referencedSOPInstanceUID: '' }],
    });
    useStructureStore.setState({ structureSets: [set], activeStructureSetId: set.id, activeStructureId: set.structures[0].id });
  });

  it('shows the number of points, the type as read, and that they are not drawn @testing:T5', () => {
    render(<StructurePanel />);

    expect(screen.getByText('1 pt')).toBeTruthy();
    expect(screen.queryByText('0.0 cc')).toBeNull();
    expect(screen.getByText('MARKER')).toBeTruthy();
    expect(screen.getByTestId('other-contours').textContent).toMatch(/1 point.*not shown/i);
  });

  it('asks before deleting it @testing:T5', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<StructurePanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete ISO' }));

    expect(confirm.mock.calls[0][0]).toContain('1 point');
    expect(useStructureStore.getState().structureSets[0].structures).toHaveLength(1);
  });

  it('gives up the read type only when the user chooses one, and undo brings it back @testing:T3', () => {
    render(<StructurePanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit active structure type' }));
    expect((screen.getByLabelText('Active structure type') as HTMLSelectElement).selectedOptions[0].textContent).toBe('MARKER');
    fireEvent.change(screen.getByLabelText('Active structure type'), { target: { value: 'OAR' } });

    expect(structure().interpretedType).toBeUndefined();
    act(() => { UndoRedoManager.undo(); });
    expect(structure().interpretedType).toBe('MARKER');
    expect(structure().type).toBe('OAR');
  });

  it('keeps the read type of a locked structure @testing:T3', () => {
    useStructureStore.getState().updateStructure('ss-1', structure().id, { isLocked: true });
    useStructureStore.getState().updateStructure('ss-1', structure().id, { type: 'PTV', interpretedType: undefined });

    expect(structure().interpretedType).toBe('MARKER');
  });
});

describe('gap check on an image set with uneven slice spacing @links:SRS-013', () => {
  it('takes the positions of the image slices @testing:T10', () => {
    const positions = [0, 2.5, 5, 7.5, 12.5, 17.5];
    const series = makeLoadedSeries();
    series.volume.dimensions = [64, 64, positions.length];
    series.volume.spacing = [1, 1, 2.5];
    series.series.instances = positions.map((z, index) => ({ sopInstanceUID: `sop-${z}`, instanceNumber: index + 1, imagePositionZ: z }));
    useVolumeStore.setState({ loadedSeries: [series], activeSeriesUID: series.seriesUID, isLoading: false, loadError: null });
    const draw = (on: number[]) => {
      const set = makeStructureSet();
      set.structures[0].contours = on.map((z) => ({
        referencedSOPInstanceUID: `sop-${z}`,
        slicePosition: z,
        points: new Float32Array([0, 0, z, 20, 0, z, 20, 20, z, 0, 20, z]),
        isClosed: true,
      }));
      useStructureStore.setState({ structureSets: [set], activeStructureSetId: set.id, activeStructureId: set.structures[0].id });
    };
    useUIStore.setState({ workflowStage: 'qa' });

    draw(positions);
    render(<StructurePanel />);
    expect(screen.queryByRole('button', { name: /Slice gap \d+ hit/ })).toBeNull();

    act(() => draw(positions.filter((z) => z !== 12.5)));
    expect(screen.getByRole('button', { name: 'Slice gap 1 hit' })).toBeTruthy();
  });
});
