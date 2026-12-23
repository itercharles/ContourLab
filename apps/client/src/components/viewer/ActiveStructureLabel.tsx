import { useEffect, useRef, useState, type KeyboardEvent, type SyntheticEvent } from 'react';
import { useStructureStore } from '../../core/store/structureStore';
import { canEditContours, useUIStore } from '../../core/store/uiStore';
import { useVolumeStore } from '../../core/store/volumeStore';
import { useStructuresLoading } from '../../core/contouring/structureGuard';

const stop = (event: SyntheticEvent) => event.stopPropagation();

/** The structure being edited, named on the axial view, with a menu to switch it or create one. */
export default function ActiveStructureLabel() {
  const stage = useUIStore((s) => s.workflowStage);
  const structuresLoading = useStructuresLoading();
  const maximizedViewport = useUIStore((s) => s.maximizedViewport);
  const setQuickCreateOpen = useUIStore((s) => s.setStructureQuickCreateOpen);
  const setSliceActionMessage = useUIStore((s) => s.setSliceActionMessage);
  const activeSeriesUID = useVolumeStore((s) => s.activeSeriesUID);
  const structureSets = useStructureStore((s) => s.structureSets);
  const activeStructureSetId = useStructureStore((s) => s.activeStructureSetId);
  const activeStructureId = useStructureStore((s) => s.activeStructureId);
  const setActiveStructure = useStructureStore((s) => s.setActiveStructure);
  const setActiveStructureSet = useStructureStore((s) => s.setActiveStructureSet);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  if (!canEditContours(stage) || structuresLoading || !activeSeriesUID) return null;
  if (maximizedViewport && maximizedViewport !== 'AXIAL') return null;

  const activeSet =
    structureSets.find((set) => set.id === activeStructureSetId && set.referencedSeriesUID === activeSeriesUID) ??
    structureSets.find((set) => set.referencedSeriesUID === activeSeriesUID);
  const activeStructure = activeSet?.id === activeStructureSetId
    ? activeSet.structures.find((structure) => structure.id === activeStructureId)
    : undefined;
  const swatch = (color: [number, number, number]) => `rgb(${color[0]}, ${color[1]}, ${color[2]})`;

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []);
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(index + 1) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(index - 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div
      ref={rootRef}
      className="absolute left-1 top-6 z-20"
      onPointerDown={stop}
      onPointerUp={stop}
      onMouseDown={stop}
      onClick={stop}
      onDoubleClick={stop}
      onContextMenu={stop}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={activeStructure ? `Active structure ${activeStructure.name}, change` : 'No active structure, choose one'}
        onClick={() => setOpen((value) => !value)}
        className="flex h-6 max-w-[200px] items-center gap-1.5 rounded border border-blue-500/50 bg-black/70 px-2 text-xs text-[#f0f6fc] hover:border-blue-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        {activeStructure ? (
          <>
            <span className="h-2.5 w-2.5 flex-none rounded-sm" style={{ backgroundColor: swatch(activeStructure.color) }} aria-hidden="true" />
            <span className="truncate">{activeStructure.name}</span>
            {activeStructure.isLocked && <span className="text-[10px] text-amber-300">locked</span>}
          </>
        ) : (
          <span className="text-[#c9d1d9]">No structure</span>
        )}
        <span aria-hidden="true" className="text-[10px] text-[#8b949e]">▾</span>
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Structures"
          onKeyDown={onMenuKeyDown}
          className="mt-1 max-h-72 w-56 overflow-y-auto rounded border border-[var(--color-border)] bg-[var(--color-elevated)] py-1"
        >
          {activeSet?.structures.map((structure) => (
            <button
              key={structure.id}
              type="button"
              role="menuitemradio"
              aria-checked={structure.id === activeStructure?.id}
              tabIndex={-1}
              onClick={() => {
                setActiveStructureSet(activeSet.id);
                setActiveStructure(structure.id);
                setSliceActionMessage(null);
                close();
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-[var(--color-text)] hover:bg-[var(--color-hover)] focus-visible:bg-[var(--color-hover)] focus-visible:outline-none"
            >
              <span className="h-2.5 w-2.5 flex-none rounded-sm" style={{ backgroundColor: swatch(structure.color) }} aria-hidden="true" />
              <span className="flex-1 truncate">{structure.name}</span>
              {structure.id === activeStructure?.id && <span aria-hidden="true" className="text-blue-400">✓</span>}
            </button>
          ))}
          {activeSet && activeSet.structures.length > 0 && <div role="separator" className="my-1 h-px bg-[var(--color-border)]" />}
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => {
              setQuickCreateOpen(true);
              setOpen(false);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-[var(--color-text)] hover:bg-[var(--color-hover)] focus-visible:bg-[var(--color-hover)] focus-visible:outline-none"
          >
            <span aria-hidden="true">+</span>
            New structure
          </button>
        </div>
      )}
    </div>
  );
}
