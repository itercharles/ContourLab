import type { ReactNode } from 'react';
import { WINDOW_LEVEL_PRESETS } from '../../core/rendering/WindowLevelPresets';
import { useUIStore, type WLPreset } from '../../core/store/uiStore';

const WL_PRESETS: WLPreset[] = ['softTissue', 'lung', 'bone', 'brain', 'mediastinum', 'abdomen', 'custom'];

function OptionButton({
  children,
  active = false,
  disabled = false,
  onClick,
}: {
  children: ReactNode;
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      data-active={active}
      onClick={onClick}
      className={`flex h-6 items-center gap-1 rounded px-2 text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
        active
          ? 'bg-blue-900/40 text-blue-200'
          : 'text-[var(--color-text-sec)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text-bright)]'
      } disabled:cursor-not-allowed disabled:text-[var(--color-text-dim)] disabled:hover:bg-transparent`}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <div className="mx-1 h-4 w-px bg-[var(--color-border)]" />;
}

function Label({ children }: { children: ReactNode }) {
  return (
    <div className="border-r border-[var(--color-border)] px-2 text-[11px] font-semibold uppercase tracking-widest text-[var(--color-text-muted)]">
      {children}
    </div>
  );
}

export default function ToolOptions() {
  const activeTool = useUIStore((s) => s.activeTool);
  const windowLevelPreset = useUIStore((s) => s.windowLevelPreset);
  const setWindowLevelPreset = useUIStore((s) => s.setWindowLevelPreset);

  if (activeTool === 'windowLevel') {
    const activePreset = WINDOW_LEVEL_PRESETS[windowLevelPreset];
    return (
      <div className="absolute left-1/2 top-2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded border border-[var(--color-border)] bg-[var(--color-surface-alt)] px-1 py-1 text-[12px] text-[var(--color-text-bright)] backdrop-blur" role="toolbar" aria-label="Window level options">
        <Label>Window</Label>
        {WL_PRESETS.map((preset) => (
          <OptionButton
            key={preset}
            active={windowLevelPreset === preset}
            onClick={() => setWindowLevelPreset(preset)}
          >
            {WINDOW_LEVEL_PRESETS[preset].label}
          </OptionButton>
        ))}
        <Divider />
        <span className="px-2 font-mono text-[11px] text-[var(--color-text-muted)]">
          W {activePreset.windowWidth} · L {activePreset.windowCenter}
        </span>
      </div>
    );
  }

  return null;
}
