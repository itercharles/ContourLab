import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  uiStore: {
    setActiveTool: vi.fn(),
    setRightSidebarOpen: vi.fn(),
    setStructureQuickCreateOpen: vi.fn(),
    setActiveViewport: vi.fn(),
    workflowStage: 'edit' as string,
  },
  volumeStore: {
    activeSeriesUID: null as string | null,
  },
  structureStore: {
    structureSets: [] as Array<{
      id: string;
      referencedSeriesUID: string;
      structures: Array<{ id: string; isLocked?: boolean }>;
    }>,
    activeStructureSetId: null as string | null,
    activeStructureId: null as string | null,
    structureLoads: [] as Array<{ seriesUID: string }>,
  },
  setActiveToolSpy: vi.fn(),
  logClientDebugSpy: vi.fn(),
}));

vi.mock('../store/uiStore', () => ({
  canEditContours: (stage: string) => stage === 'edit',
  QUICK_CREATE_TOOLS: new Set(['freehand', 'polygon', 'brush']),
  useUIStore: {
    getState: vi.fn(() => mocks.uiStore),
  },
}));

vi.mock('../store/volumeStore', () => ({
  useVolumeStore: {
    getState: vi.fn(() => mocks.volumeStore),
  },
}));

vi.mock('../store/structureStore', () => ({
  useStructureStore: {
    getState: vi.fn(() => mocks.structureStore),
  },
}));

vi.mock('../rendering/MPRController', () => ({
  MPRController: {
    setActiveTool: mocks.setActiveToolSpy,
    clearPrimaryTool: vi.fn(),
  },
}));

vi.mock('../debug/clientDebugLog', () => ({
  logClientDebug: mocks.logClientDebugSpy,
}));

import { installViewerShortcutHandler } from './viewerShortcuts';

describe('installViewerShortcutHandler', () => {
  beforeEach(() => {
    mocks.uiStore.workflowStage = 'edit';
    mocks.volumeStore.activeSeriesUID = null;
    mocks.structureStore.structureSets = [];
    mocks.structureStore.activeStructureSetId = null;
    mocks.structureStore.activeStructureId = null;
    mocks.structureStore.structureLoads = [];
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('@links:SRS-073 @testing:T1 ignores contour shortcuts while the structure set is loading but keeps navigation', () => {
    mocks.volumeStore.activeSeriesUID = 'series-1';
    mocks.structureStore.structureLoads = [{ seriesUID: 'series-1' }];
    const cleanup = installViewerShortcutHandler();
    for (const key of ['f', 'g', 'b', 'e', 'd']) window.dispatchEvent(new KeyboardEvent('keydown', { key }));
    expect(mocks.uiStore.setActiveTool).not.toHaveBeenCalled();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z' }));
    expect(mocks.uiStore.setActiveTool).toHaveBeenCalledWith('zoom');
    cleanup();
  });

  it('@links:SRS-037 @testing:T2 ignores contour shortcuts in the QA stage but keeps navigation', () => {
    mocks.uiStore.workflowStage = 'qa';
    const cleanup = installViewerShortcutHandler();

    for (const key of ['f', 'd', 'g', 'b', 'e']) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key }));
    }
    expect(mocks.uiStore.setActiveTool).not.toHaveBeenCalled();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm' }));
    expect(mocks.uiStore.setActiveTool).toHaveBeenCalledWith('measureDistance');

    cleanup();
  });

  it('@links:SRS-038 @testing:T5 activates the Select tool with V, also in the QA stage', () => {
    mocks.uiStore.workflowStage = 'qa';
    const cleanup = installViewerShortcutHandler();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v' }));

    expect(mocks.uiStore.setActiveTool).toHaveBeenCalledWith('pointer');
    expect(mocks.setActiveToolSpy).not.toHaveBeenCalled();

    cleanup();
  });

  it('opens the sidebar for Edit and Eraser when no image set is loaded', () => {
    const cleanup = installViewerShortcutHandler();

    for (const key of ['f', 'd', 'g', 'b', 'e']) window.dispatchEvent(new KeyboardEvent('keydown', { key }));

    for (const tool of ['freehand', 'edit', 'polygon', 'brush', 'eraser']) {
      expect(mocks.uiStore.setActiveTool).toHaveBeenCalledWith(tool);
    }
    // No image set: no card, the panel opens as before
    expect(mocks.uiStore.setStructureQuickCreateOpen).not.toHaveBeenCalled();
    expect(mocks.uiStore.setRightSidebarOpen).toHaveBeenCalledWith(true);
    expect(mocks.setActiveToolSpy).not.toHaveBeenCalled();

    cleanup();
  });

  it('@links:SRS-054 @testing:T1 opens the card for drawing tools with an image set and no structure', () => {
    mocks.volumeStore.activeSeriesUID = 'series-1';
    const cleanup = installViewerShortcutHandler();

    for (const key of ['f', 'g', 'b']) window.dispatchEvent(new KeyboardEvent('keydown', { key }));
    expect(mocks.uiStore.setStructureQuickCreateOpen).toHaveBeenCalledTimes(3);
    expect(mocks.uiStore.setRightSidebarOpen).not.toHaveBeenCalled();

    vi.clearAllMocks();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e' }));
    expect(mocks.uiStore.setStructureQuickCreateOpen).not.toHaveBeenCalled();
    expect(mocks.uiStore.setRightSidebarOpen).toHaveBeenCalledWith(true);

    cleanup();
  });

  it('@links:SRS-054 @testing:T7 ignores shortcut keys typed in the name field', () => {
    mocks.volumeStore.activeSeriesUID = 'series-1';
    const cleanup = installViewerShortcutHandler();
    const input = document.createElement('input');
    document.body.appendChild(input);

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }));
    expect(mocks.uiStore.setActiveTool).not.toHaveBeenCalled();

    cleanup();
  });

  it('activates contour tool shortcuts when a drawable structure is selected', () => {
    mocks.volumeStore.activeSeriesUID = 'series-1';
    mocks.structureStore.structureSets = [
      {
        id: 'ss-1',
        referencedSeriesUID: 'series-1',
        structures: [{ id: 'structure-1', isLocked: false }],
      },
    ];
    mocks.structureStore.activeStructureSetId = 'ss-1';
    mocks.structureStore.activeStructureId = 'structure-1';

    const cleanup = installViewerShortcutHandler();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e' }));

    expect(mocks.uiStore.setActiveViewport).toHaveBeenCalledWith('AXIAL');
    expect(mocks.uiStore.setActiveTool).toHaveBeenCalledWith('freehand');
    expect(mocks.uiStore.setActiveTool).toHaveBeenCalledWith('edit');
    expect(mocks.uiStore.setActiveTool).toHaveBeenCalledWith('polygon');
    expect(mocks.uiStore.setActiveTool).toHaveBeenCalledWith('brush');
    expect(mocks.uiStore.setActiveTool).toHaveBeenCalledWith('eraser');
    expect(mocks.setActiveToolSpy).not.toHaveBeenCalled();

    cleanup();
  });

  it('activates matching Cornerstone tools for view shortcuts', async () => {
    const cleanup = installViewerShortcutHandler();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }));

    await vi.waitFor(() => {
      expect(mocks.setActiveToolSpy).toHaveBeenCalledWith('Zoom');
      expect(mocks.setActiveToolSpy).toHaveBeenCalledWith('Pan');
      expect(mocks.setActiveToolSpy).toHaveBeenCalledWith('StackScroll');
      expect(mocks.setActiveToolSpy).toHaveBeenCalledWith('WindowLevel');
    });

    cleanup();
  });

  it('activates measurement shortcuts without Cornerstone tool binding', async () => {
    const cleanup = installViewerShortcutHandler();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h' }));

    expect(mocks.uiStore.setActiveTool).toHaveBeenCalledWith('measureDistance');
    expect(mocks.uiStore.setActiveTool).toHaveBeenCalledWith('measureAngle');
    expect(mocks.uiStore.setActiveTool).toHaveBeenCalledWith('measureArea');
    expect(mocks.uiStore.setActiveTool).toHaveBeenCalledWith('huProbe');
    expect(mocks.setActiveToolSpy).not.toHaveBeenCalled();

    cleanup();
  });

  it('@links:SRS-054 @testing:T1 opens the card when the structure set belongs to another series', () => {
    mocks.volumeStore.activeSeriesUID = 'series-2';
    mocks.structureStore.structureSets = [
      {
        id: 'ss-1',
        referencedSeriesUID: 'series-1',
        structures: [{ id: 'structure-1', isLocked: false }],
      },
    ];
    mocks.structureStore.activeStructureSetId = 'ss-1';
    mocks.structureStore.activeStructureId = 'structure-1';

    const cleanup = installViewerShortcutHandler();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' }));

    // Tool activates — ContourOverlay will block drawing until a structure is selected
    expect(mocks.uiStore.setActiveTool).toHaveBeenCalledWith('freehand');
    expect(mocks.uiStore.setStructureQuickCreateOpen).toHaveBeenCalledWith(true);
    expect(mocks.uiStore.setActiveViewport).toHaveBeenCalledWith('AXIAL');

    cleanup();
  });
});
