import { useDoseStore } from '../../core/store/doseStore';
import DvhPlot from './DvhPlot';
import ThreeDViewport from './ThreeDViewport';

/** The fourth viewport: the 3D view, or with a dose loaded a choice of 3D view and DVH plot (SRS-062 T1). */
export default function FourthViewport({ className = '' }: { className?: string }) {
  const hasDose = useDoseStore((s) => s.grid !== null);
  const mode = useDoseStore((s) => s.fourthViewMode);
  const showDvh = hasDose && mode === 'dvh';
  return (
    <div className={`relative h-full w-full ${className}`}>
      {/* The 3D view stays mounted under the plot so switching back does not rebuild its scene. */}
      <ThreeDViewport />
      {showDvh ? <DvhPlot /> : null}
      {hasDose ? (
        <div className="absolute left-1 top-7 z-30 flex text-[11px]" role="group" aria-label="Fourth view">
          {(['3d', 'dvh'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => useDoseStore.getState().setFourthViewMode(value)}
              className={`border border-[var(--color-border)] px-1.5 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${mode === value ? 'bg-blue-600 text-white' : 'bg-black/70 text-[var(--color-text-sec)] hover:bg-[var(--color-hover)]'}`}
            >
              {value === '3d' ? '3D' : 'DVH'}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
