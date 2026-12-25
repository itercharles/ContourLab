import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { SliceActionResult } from '../contouring/sliceActions';

export type ViewerTool =
  | 'none'
  | 'pointer'
  | 'windowLevel'
  | 'zoom'
  | 'pan'
  | 'scroll'
  | 'crosshairs'
  | 'measureDistance'
  | 'measureAngle'
  | 'measureArea'
  | 'huProbe'
  | 'edit'
  | 'freehand'
  | 'polygon'
  | 'brush'
  | 'eraser';

export const BRUSH_SIZE_MIN_MM = 1;
export const BRUSH_SIZE_MAX_MM = 50;

export type StructureOperationPanel = 'margin' | 'interpolate' | 'boolean' | null;
export type Theme = 'dark' | 'light';
export type WorkflowStage = 'edit' | 'qa' | 'review';
export function canEditContours(stage: WorkflowStage): boolean {
  return stage !== 'qa';
}

/** The drawing tools that open the structure creation card when there is no structure to draw on. */
export const QUICK_CREATE_TOOLS: ReadonlySet<ViewerTool> = new Set<ViewerTool>(['freehand', 'polygon', 'brush']);

const CONTOUR_EDIT_TOOLS: ReadonlySet<ViewerTool> = new Set<ViewerTool>(['edit', 'freehand', 'polygon', 'brush', 'eraser']);

export type SidePanelTab = 'structures' | 'qa' | 'review' | 'audit';

export type WLPreset = 'lung' | 'bone' | 'softTissue' | 'brain' | 'mediastinum' | 'abdomen' | 'custom';
export type ViewportOrientation = 'AXIAL' | 'SAGITTAL' | 'CORONAL';
/** The views that can fill the work area; FOURTH is the quadrant with the 3D view and the DVH. */
export type MaximizableView = ViewportOrientation | 'FOURTH';

interface UIState {
  activeTool: ViewerTool;
  windowLevelPreset: WLPreset;
  brushSizeMm: number;
  rightSidebarOpen: boolean;
  leftSidebarOpen: boolean;
  crosshairsEnabled: boolean;
  activeViewport: ViewportOrientation | null;
  activeStructureOperationPanel: StructureOperationPanel;
  structureQuickCreateOpen: boolean;
  /** Result of the last Clear slice or Copy previous slice, shown on the axial view until the next action. */
  sliceActionMessage: SliceActionResult | null;
  theme: Theme;
  maximizedViewport: MaximizableView | null;
  workflowStage: WorkflowStage;
  sidePanelTab: SidePanelTab;
  setActiveTool: (tool: ViewerTool) => void;
  setActiveStructureOperationPanel: (panel: StructureOperationPanel) => void;
  setStructureQuickCreateOpen: (open: boolean) => void;
  setSliceActionMessage: (message: SliceActionResult | null) => void;
  setWindowLevelPreset: (preset: WLPreset) => void;
  /** Brush and eraser diameter in millimetres, clamped to 1–50. */
  setBrushSizeMm: (mm: number) => void;
  toggleRightSidebar: () => void;
  setRightSidebarOpen: (open: boolean) => void;
  toggleLeftSidebar: () => void;
  setLeftSidebarOpen: (open: boolean) => void;
  setCrosshairsEnabled: (v: boolean) => void;
  setActiveViewport: (v: ViewportOrientation | null) => void;
  setTheme: (t: Theme) => void;
  toggleMaximizeViewport: (viewport: MaximizableView | null) => void;
  resetMaximizeViewport: () => void;
  setWorkflowStage: (stage: WorkflowStage) => void;
  setSidePanelTab: (tab: SidePanelTab) => void;
}

function getBrowserStorage(): Storage | null {
  if (typeof window === 'undefined') return null;

  try {
    const storage = window.localStorage;
    return typeof storage?.getItem === 'function' && typeof storage?.setItem === 'function' ? storage : null;
  } catch {
    return null;
  }
}

function initTheme(): Theme {
  const saved = getBrowserStorage()?.getItem('contourlab-theme') ?? null;
  const t: Theme = saved === 'light' ? 'light' : 'dark';
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = t;
  }
  return t;
}

export const useUIStore = create<UIState>()(
  immer((set) => ({
    activeTool: 'none',
    windowLevelPreset: 'softTissue',
    brushSizeMm: 10,
    rightSidebarOpen: true,
    leftSidebarOpen: false,
    crosshairsEnabled: false,
    activeViewport: null,
    activeStructureOperationPanel: null,
    structureQuickCreateOpen: false,
    sliceActionMessage: null,
    theme: initTheme(),
    maximizedViewport: null,
    workflowStage: 'edit',
    sidePanelTab: 'structures',

    setActiveTool: (tool) =>
      set((state) => {
        state.activeTool = tool;
        state.sliceActionMessage = null;
        if (!QUICK_CREATE_TOOLS.has(tool)) state.structureQuickCreateOpen = false;
      }),
    setStructureQuickCreateOpen: (open) =>
      set((state) => {
        state.structureQuickCreateOpen = open;
      }),
    setSliceActionMessage: (message) =>
      set((state) => {
        state.sliceActionMessage = message;
      }),
    setActiveStructureOperationPanel: (panel) =>
      set((state) => {
        state.activeStructureOperationPanel = panel;
      }),
    setWindowLevelPreset: (preset) =>
      set((state) => {
        state.windowLevelPreset = preset;
      }),
    setBrushSizeMm: (mm) =>
      set((state) => {
        state.brushSizeMm = Math.min(BRUSH_SIZE_MAX_MM, Math.max(BRUSH_SIZE_MIN_MM, Math.round(mm)));
      }),
    toggleRightSidebar: () =>
      set((state) => {
        state.rightSidebarOpen = !state.rightSidebarOpen;
      }),
    setRightSidebarOpen: (open) =>
      set((state) => {
        state.rightSidebarOpen = open;
      }),
    toggleLeftSidebar: () =>
      set((state) => {
        state.leftSidebarOpen = !state.leftSidebarOpen;
      }),
    setLeftSidebarOpen: (open) =>
      set((state) => {
        state.leftSidebarOpen = open;
      }),
    setCrosshairsEnabled: (v) =>
      set((state) => {
        state.crosshairsEnabled = v;
      }),
    setActiveViewport: (v) =>
      set((state) => {
        state.activeViewport = v;
      }),
    setTheme: (t) =>
      set((state) => {
        state.theme = t;
        if (typeof document !== 'undefined') {
          document.documentElement.dataset.theme = t;
        }
        getBrowserStorage()?.setItem('contourlab-theme', t);
      }),
    toggleMaximizeViewport: (viewport) =>
      set((state) => {
        if (state.maximizedViewport === viewport) {
          state.maximizedViewport = null;
        } else {
          state.maximizedViewport = viewport;
        }
      }),
    resetMaximizeViewport: () =>
      set((state) => {
        state.maximizedViewport = null;
      }),
    setWorkflowStage: (stage) =>
      set((state) => {
        state.workflowStage = stage;
        if (!canEditContours(stage)) {
          if (CONTOUR_EDIT_TOOLS.has(state.activeTool)) state.activeTool = 'none';
          state.activeStructureOperationPanel = null;
          state.structureQuickCreateOpen = false;
          state.sliceActionMessage = null;
        }
        state.sidePanelTab =
          stage === 'edit' ? 'structures' :
          stage === 'qa'   ? 'qa' :
          'review';
      }),
    setSidePanelTab: (tab) =>
      set((state) => {
        state.sidePanelTab = tab;
      }),
  }))
);
