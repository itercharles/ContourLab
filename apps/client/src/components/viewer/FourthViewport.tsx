import { useState } from 'react';
import { useDoseStore } from '../../core/store/doseStore';
import { useUIStore } from '../../core/store/uiStore';
import BevViewport from './BevViewport';
import DvhMenu from './DvhMenu';
import DvhPlot from './DvhPlot';
import DvhPlotNoDose from './DvhPlotNoDose';
import ThreeDViewport from './ThreeDViewport';
import ViewportContextMenu from './ViewportContextMenu';

/** The fourth viewport: tabs in its title strip choose the 3D view, the DVH (SRS-062 T1) or the beam's eye view (SRS-076); the right-click menu holds the rest (SRS-018). */
export default function FourthViewport({ className = '' }: { className?: string }) {
  const hasDose = useDoseStore((s) => s.grid !== null);
  const hasPlot = useDoseStore((s) => s.fourthViewMode === 'dvh' && s.grid !== null && s.grid.derived?.operation !== 'difference');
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
      <div className="flex h-[22px] shrink-0 border-b border-[var(--color-border)] bg-[var(--color-header)] text-[11px]" role="group" aria-label="Fourth view">
        {(['3d', 'dvh', 'bev'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode === value}
            onClick={() => useDoseStore.getState().setFourthViewMode(value)}
            className={`px-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${mode === value ? 'bg-[var(--color-hover)] text-[var(--color-text)]' : 'text-[var(--color-text-sec)] hover:text-[var(--color-text)]'}`}
          >
            {value.toUpperCase()}
          </button>
        ))}
      </div>
      <div className="relative min-h-0 flex-1">
        {/* The 3D view stays mounted under the others so switching back does not rebuild its scene. */}
        <ThreeDViewport />
        {mode === 'dvh' ? hasDose ? <DvhPlot /> : <DvhPlotNoDose /> : null}
        {mode === 'bev' ? <BevViewport /> : null}
      </div>
      {contextMenu && (
        <ViewportContextMenu
          orientation="FOURTH"
          isMaximized={isMaximized}
          onMaximize={toggleMaximizeViewport}
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
        >
          {hasPlot ? <DvhMenu /> : null}
        </ViewportContextMenu>
      )}
    </div>
  );
}
