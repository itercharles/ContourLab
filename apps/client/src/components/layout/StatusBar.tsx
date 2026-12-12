import { useUIStore, type ViewerTool } from '../../core/store/uiStore';
import { useAxialSliceStore, type AxialSlice } from '../../core/store/axialSliceStore';
import type { SeriesFrame } from '../../core/contouring/previousContourSlice';

const TOOL_LABELS: Record<ViewerTool, string> = {
  none: 'n/a',
  pointer: 'Select',
  windowLevel: 'Window/Level',
  zoom: 'Zoom',
  pan: 'Pan',
  scroll: 'Scroll',
  crosshairs: 'Crosshair',
  measureDistance: 'Distance',
  measureAngle: 'Angle',
  measureArea: 'Area',
  huProbe: 'HU Probe',
  edit: 'Edit contour',
  freehand: 'Freehand',
  polygon: 'Polygon',
  brush: 'Brush',
  eraser: 'Eraser',
};

/** The axial slice shown, as its number in series image order over the image count and its position; a dash when none. */
function formatAxialSlice(current: AxialSlice | null, frames: SeriesFrame[]): string {
  if (!current || frames.length === 0) return '—';
  let index = frames.findIndex((frame) => frame.sopInstanceUID === current.sopInstanceUID);
  if (index < 0) {
    index = frames.findIndex((frame) => Math.abs(frame.sliceLocation - current.slicePosition) <= current.tolerance);
  }
  if (index < 0) return '—';
  return `${index + 1}/${frames.length} · ${current.slicePosition.toFixed(1)} mm`;
}

function StatusItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center gap-1.5 border-r border-[var(--color-border)] px-2">
      <span className="font-semibold uppercase tracking-widest text-[var(--color-text-muted)]">{label}</span>
      <span className="font-mono text-[var(--color-text-sec)]">{value}</span>
    </div>
  );
}

export default function StatusBar() {
  const activeTool = useUIStore((s) => s.activeTool);
  const brushSizeMm = useUIStore((s) => s.brushSizeMm);
  const activeViewport = useUIStore((s) => s.activeViewport);
  const axialSlice = useAxialSliceStore((s) => s.current);
  const axialFrames = useAxialSliceStore((s) => s.frames);

  return (
    <footer className="flex h-6 flex-none items-center border-t border-[var(--color-border)] bg-[var(--color-header)] text-[11px] text-[var(--color-text-sec)]">
      <StatusItem label="tool" value={TOOL_LABELS[activeTool]} />
      <StatusItem label="view" value={activeViewport ?? 'n/a'} />
      <StatusItem label="slice" value={formatAxialSlice(axialSlice, axialFrames)} />
      {(activeTool === 'brush' || activeTool === 'eraser') && (
        <StatusItem label="brush" value={`${brushSizeMm} mm`} />
      )}
      <div className="flex-1" />
    </footer>
  );
}
