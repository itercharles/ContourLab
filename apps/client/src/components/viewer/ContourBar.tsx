import { useState } from 'react';
import { activateTool } from '../../core/input/viewerShortcuts';
import { clearCurrentSlice, copyPreviousSlice, type SliceActionResult } from '../../core/contouring/sliceActions';
import { useStructureStore } from '../../core/store/structureStore';
import { canEditContours, useUIStore, type ViewerTool } from '../../core/store/uiStore';
import { useVolumeStore } from '../../core/store/volumeStore';
import { ToolIcon } from './ToolRail';

interface BarTool {
  id: ViewerTool;
  name: string;
  icon: 'pen' | 'polygon' | 'brush' | 'eraser' | 'edit';
  shortcut: string;
}

const ADD_TOOLS: BarTool[] = [
  { id: 'freehand', name: 'Freehand', icon: 'pen', shortcut: 'F' },
  { id: 'polygon', name: 'Polygon', icon: 'polygon', shortcut: 'G' },
  { id: 'brush', name: 'Brush', icon: 'brush', shortcut: 'B' },
];
const REMOVE_TOOLS: BarTool[] = [{ id: 'eraser', name: 'Eraser', icon: 'eraser', shortcut: 'E' }];
const ADJUST_TOOLS: BarTool[] = [{ id: 'edit', name: 'Edit contour', icon: 'edit', shortcut: 'D' }];

const BUTTON_BASE =
  'flex h-7 items-center gap-1.5 rounded px-2 text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-40';
const BUTTON_IDLE = 'bg-[var(--color-hover)] text-[var(--color-text-sec)] hover:text-[var(--color-text-bright)]';
const BUTTON_ACTIVE = 'bg-blue-600 text-white';

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5" role="group" aria-label={label}>
      <span className="text-[10px] font-semibold uppercase tracking-widest text-[var(--color-text-muted)]">{label}</span>
      <div className="flex items-center gap-1">{children}</div>
    </div>
  );
}

/** The contour tools in one bar above the viewports, grouped by task, with the active structure. */
export default function ContourBar() {
  const stage = useUIStore((s) => s.workflowStage);
  const activeTool = useUIStore((s) => s.activeTool);
  const activeViewport = useUIStore((s) => s.activeViewport);
  const brushRadius = useUIStore((s) => s.brushRadius);
  const setBrushRadius = useUIStore((s) => s.setBrushRadius);
  const setQuickCreateOpen = useUIStore((s) => s.setStructureQuickCreateOpen);
  const activeSeriesUID = useVolumeStore((s) => s.activeSeriesUID);
  const structureSets = useStructureStore((s) => s.structureSets);
  const activeStructureSetId = useStructureStore((s) => s.activeStructureSetId);
  const activeStructureId = useStructureStore((s) => s.activeStructureId);
  const setActiveStructure = useStructureStore((s) => s.setActiveStructure);
  const setActiveStructureSet = useStructureStore((s) => s.setActiveStructureSet);
  const [message, setMessage] = useState<SliceActionResult | null>(null);

  if (!canEditContours(stage)) return null;

  const activeSet = structureSets.find(
    (set) => set.id === activeStructureSetId && set.referencedSeriesUID === activeSeriesUID
  );
  const activeStructure = activeSet?.structures.find((structure) => structure.id === activeStructureId);
  const axialShown = activeViewport !== 'SAGITTAL' && activeViewport !== 'CORONAL';
  const axialOnlyTitle = (title: string) => (axialShown ? title : `${title}: switch to the axial view`);

  const renderTool = (tool: BarTool) => {
    const active = activeTool === tool.id;
    return (
      <button
        key={tool.id}
        type="button"
        aria-label={`${tool.name} (${tool.shortcut})`}
        aria-pressed={active}
        title={`${tool.name} (${tool.shortcut})`}
        onClick={() => {
          setMessage(null);
          void activateTool(tool.id);
        }}
        className={`${BUTTON_BASE} ${active ? BUTTON_ACTIVE : BUTTON_IDLE}`}
      >
        <ToolIcon name={tool.icon} />
        <span>{tool.name}</span>
        <span className="font-mono text-[11px] opacity-75">{tool.shortcut}</span>
      </button>
    );
  };

  const runSliceAction = (action: () => SliceActionResult) => setMessage(action());

  return (
    <div
      role="toolbar"
      aria-label="Contour tools"
      className="flex flex-none flex-wrap items-end gap-3 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5"
    >
      <Group label="Structure">
        <label className="flex items-center gap-1.5">
          {activeStructure && (
            <span
              className="h-2.5 w-2.5 flex-none rounded-sm"
              style={{ backgroundColor: `rgb(${activeStructure.color[0]}, ${activeStructure.color[1]}, ${activeStructure.color[2]})` }}
              aria-hidden="true"
            />
          )}
          <select
            aria-label="Active structure"
            value={activeStructure?.id ?? ''}
            disabled={!activeSet || activeSet.structures.length === 0}
            onChange={(event) => {
              if (activeSet) setActiveStructureSet(activeSet.id);
              setActiveStructure(event.target.value || null);
            }}
            className="h-7 max-w-[160px] border border-[var(--color-border-input)] bg-[var(--color-elevated)] px-1 text-[12px] text-[var(--color-text-bright)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40"
          >
            {!activeStructure && <option value="">No structure selected</option>}
            {activeSet?.structures.map((structure) => (
              <option key={structure.id} value={structure.id}>
                {structure.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          aria-label="New structure"
          disabled={!activeSeriesUID}
          onClick={() => {
            setMessage(null);
            setQuickCreateOpen(true);
          }}
          className={`${BUTTON_BASE} ${activeStructure ? BUTTON_IDLE : BUTTON_ACTIVE}`}
        >
          <span aria-hidden="true">+</span>
          <span>New structure</span>
        </button>
      </Group>
      <Group label="Add">{ADD_TOOLS.map(renderTool)}</Group>
      <Group label="Remove">
        {REMOVE_TOOLS.map(renderTool)}
        <button
          type="button"
          aria-label="Clear slice"
          disabled={!axialShown}
          title={axialOnlyTitle('Clear slice')}
          onClick={() => runSliceAction(clearCurrentSlice)}
          className={`${BUTTON_BASE} ${BUTTON_IDLE}`}
        >
          <span>Clear slice</span>
        </button>
      </Group>
      <Group label="Adjust">
        {ADJUST_TOOLS.map(renderTool)}
        <button
          type="button"
          aria-label="Copy previous slice"
          disabled={!axialShown}
          title={axialOnlyTitle('Copy previous slice')}
          onClick={() => runSliceAction(copyPreviousSlice)}
          className={`${BUTTON_BASE} ${BUTTON_IDLE}`}
        >
          <span>Copy previous slice</span>
        </button>
      </Group>
      {(activeTool === 'brush' || activeTool === 'eraser') && (
        <Group label="Size">
          <input
            aria-label={activeTool === 'brush' ? 'Brush size' : 'Eraser size'}
            type="range"
            min={1}
            max={30}
            value={brushRadius}
            onChange={(event) => setBrushRadius(Number(event.target.value))}
            className="w-24 accent-blue-500"
          />
          <span className="min-w-[34px] font-mono text-[11px] text-[var(--color-text-bright)]">{brushRadius}px</span>
        </Group>
      )}
      {message && (
        <span
          role="status"
          className={`self-center text-[11px] ${message.ok ? 'text-[var(--color-text-sec)]' : 'text-amber-400'}`}
        >
          {message.message}
        </span>
      )}
    </div>
  );
}
