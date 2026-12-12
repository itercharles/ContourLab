import { useEffect, useRef, type SyntheticEvent } from 'react';
import { useStructureStore } from '../../core/store/structureStore';
import { canEditContours, useUIStore, type ViewportOrientation } from '../../core/store/uiStore';

const stop = (event: SyntheticEvent) => event.stopPropagation();

/**
 * The size of the Brush (and of the Eraser in the sagittal and coronal views) on each view where it
 * applies, and on the axial view the result of the last slice action. Shown whatever view is active,
 * so the size can be set before the first stroke.
 */
export default function ContourToolOptions({ orientation }: { orientation: ViewportOrientation }) {
  const stage = useUIStore((s) => s.workflowStage);
  const activeTool = useUIStore((s) => s.activeTool);
  const maximizedViewport = useUIStore((s) => s.maximizedViewport);
  const brushRadius = useUIStore((s) => s.brushRadius);
  const setBrushRadius = useUIStore((s) => s.setBrushRadius);
  const message = useUIStore((s) => s.sliceActionMessage);
  const setMessage = useUIStore((s) => s.setSliceActionMessage);
  const activeStructureId = useStructureStore((s) => s.activeStructureId);
  const lastStructureId = useRef(activeStructureId);

  useEffect(() => {
    if (lastStructureId.current === activeStructureId) return;
    lastStructureId.current = activeStructureId;
    if (orientation === 'AXIAL') setMessage(null);
  }, [activeStructureId, orientation, setMessage]);

  if (!canEditContours(stage)) return null;
  if (maximizedViewport && maximizedViewport !== orientation) return null;

  const sizeLabel =
    activeTool === 'brush'
      ? 'Brush size'
      : activeTool === 'eraser' && orientation !== 'AXIAL'
        ? 'Eraser size'
        : null;
  const showMessage = orientation === 'AXIAL' && message !== null;
  if (!sizeLabel && !showMessage) return null;

  return (
    <div
      className="absolute bottom-2 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1"
      onPointerDown={stop}
      onPointerUp={stop}
      onMouseDown={stop}
      onClick={stop}
      onDoubleClick={stop}
      onContextMenu={stop}
      onWheel={stop}
    >
      {showMessage && (
        <span
          role="status"
          className={`max-w-[320px] rounded border border-[var(--color-border)] bg-[var(--color-surface)]/90 px-2 py-1 text-xs ${
            message.ok ? 'text-[var(--color-text-sec)]' : 'text-amber-400'
          }`}
        >
          {message.message}
        </span>
      )}
      {sizeLabel && (
        <label className="flex h-7 items-center gap-2 whitespace-nowrap rounded border border-[var(--color-border)] bg-[var(--color-surface)]/90 px-2.5 text-xs text-[var(--color-text)]">
          <span className="font-semibold text-blue-400">{sizeLabel === 'Brush size' ? 'Brush' : 'Eraser'}</span>
          <input
            aria-label={sizeLabel}
            type="range"
            min={1}
            max={30}
            value={brushRadius}
            onChange={(event) => setBrushRadius(Number(event.target.value))}
            className="w-24 accent-blue-500"
          />
          <span className="min-w-[38px] font-mono text-[var(--color-text-bright)]">{brushRadius} px</span>
        </label>
      )}
    </div>
  );
}
