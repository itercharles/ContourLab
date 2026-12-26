import { useState } from 'react';
import { useDoseStore } from '../../core/store/doseStore';
import { useUIStore } from '../../core/store/uiStore';
import DvhPlot from './DvhPlot';
import DvhPlotNoDose from './DvhPlotNoDose';
import ThreeDViewport from './ThreeDViewport';
import ViewportContextMenu from './ViewportContextMenu';

const BUTTON = 'border border-[var(--color-border)] px-1.5 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';

/** The fourth viewport: the 3D view or the DVH (SRS-062 T1). The right-click menu maximizes it (SRS-018). */
export default function FourthViewport({ className = '' }: { className?: string }) {
  const hasDose = useDoseStore((s) => s.grid !== null);
  const mode = useDoseStore((s) => s.fourthViewMode);
  const isMaximized = useUIStore((s) => s.maximizedViewport === 'FOURTH');
  const toggleMaximizeViewport = useUIStore((s) => s.toggleMaximizeViewport);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <div
      className={`flex h-full min-h-0 w-full min-w-0 flex-col ${className}`}
      onContextMenu={(event) => {
        event.preventDefault();
        setContextMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-[var(--color-border)] bg-[var(--color-header)] px-1 py-0.5 text-[11px] text-[var(--color-text-sec)]">
        <div className="flex" role="group" aria-label="Fourth view">
          {(['3d', 'dvh'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => useDoseStore.getState().setFourthViewMode(value)}
              className={`${BUTTON} ${mode === value ? 'bg-blue-600 text-white' : 'hover:bg-[var(--color-hover)]'}`}
            >
              {value === '3d' ? '3D' : 'DVH'}
            </button>
          ))}
        </div>
        {mode === '3d' ? <span className="ml-auto truncate pr-1 text-[var(--color-text-muted)]">Drag to turn · right-click for options</span> : null}
      </div>
      <div className="relative min-h-0 flex-1">
        {/* The 3D view stays mounted under the DVH so switching back does not rebuild its scene. */}
        <ThreeDViewport />
        {mode === 'dvh' ? hasDose ? <DvhPlot /> : <DvhPlotNoDose /> : null}
      </div>
      {contextMenu && (
        <ViewportContextMenu
          orientation="FOURTH"
          isMaximized={isMaximized}
          onMaximize={toggleMaximizeViewport}
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}
