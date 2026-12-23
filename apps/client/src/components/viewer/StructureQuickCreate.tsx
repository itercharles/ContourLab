import { useEffect, useRef, useState } from 'react';
import type { StructureType } from '@contourlab/shared-types';
import { DEFAULT_COLORS_BY_TYPE, inferTypeFromName } from '../../core/structures/NamingConventions';
import { createStructureForSeries } from '../../core/structures/createStructureForSeries';
import { canEditContours, useUIStore } from '../../core/store/uiStore';
import { useVolumeStore } from '../../core/store/volumeStore';
import { useStructuresLoading } from '../../core/contouring/structureGuard';

type TypeChoice = 'target' | 'oar' | 'external';

const TYPE_CHOICES: Array<{ id: TypeChoice; label: string }> = [
  { id: 'target', label: 'Target' },
  { id: 'oar', label: 'Organ at risk' },
  { id: 'external', label: 'External' },
];

const COMMON_NAMES = ['PTV', 'CTV', 'GTV', 'BrainStem', 'SpinalCord', 'Lung_L', 'Lung_R', 'Heart', 'Body'];

function choiceForName(name: string): TypeChoice {
  const inferred = inferTypeFromName(name);
  if (inferred === 'GTV' || inferred === 'CTV' || inferred === 'PTV') return 'target';
  if (inferred === 'EXTERNAL') return 'external';
  return 'oar';
}

function structureTypeFor(choice: TypeChoice, name: string): StructureType {
  if (choice === 'target') {
    const inferred = inferTypeFromName(name);
    return inferred === 'GTV' || inferred === 'CTV' || inferred === 'PTV' ? inferred : 'PTV';
  }
  return choice === 'external' ? 'EXTERNAL' : 'OAR';
}

/** The card that names a new structure on the image, so a drawing tool can be used at once. */
export default function StructureQuickCreate() {
  const open = useUIStore((s) => s.structureQuickCreateOpen);
  const stage = useUIStore((s) => s.workflowStage);
  const structuresLoading = useStructuresLoading();
  const activeTool = useUIStore((s) => s.activeTool);
  const setOpen = useUIStore((s) => s.setStructureQuickCreateOpen);
  const setActiveTool = useUIStore((s) => s.setActiveTool);
  const setActiveViewport = useUIStore((s) => s.setActiveViewport);
  const activeSeriesUID = useVolumeStore((s) => s.activeSeriesUID);
  const [name, setName] = useState('');
  const [choice, setChoice] = useState<TypeChoice>('target');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName('');
    setChoice('target');
    setError(null);
    inputRef.current?.focus();
  }, [open]);

  const seriesRef = useRef(activeSeriesUID);
  useEffect(() => {
    if (seriesRef.current === activeSeriesUID) return;
    seriesRef.current = activeSeriesUID;
    setOpen(false);
  }, [activeSeriesUID, setOpen]);

  if (!open || !canEditContours(stage) || structuresLoading) return null;

  const type = structureTypeFor(choice, name);
  const [r, g, b] = DEFAULT_COLORS_BY_TYPE[type];

  const close = () => {
    setOpen(false);
    if (activeTool !== 'none' && activeTool !== 'edit' && activeTool !== 'eraser') setActiveTool('none');
  };

  const create = () => {
    const result = createStructureForSeries(activeSeriesUID, name, type);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setOpen(false);
    setActiveViewport('AXIAL');
  };

  return (
    <div
      role="dialog"
      aria-label="New structure"
      className="absolute left-3 top-3 z-30 flex w-[340px] flex-col gap-2 rounded border border-[var(--color-border)] bg-[var(--color-elevated)] p-3 text-[12px] text-[var(--color-text-bright)]"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="font-semibold">Name the structure you want to draw</div>
      <label className="flex flex-col gap-1">
        <span className="text-[11px] text-[var(--color-text-sec)]">Structure name</span>
        <input
          ref={inputRef}
          type="text"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setChoice(choiceForName(event.target.value));
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              create();
            }
          }}
          placeholder="e.g. PTV, BrainStem…"
          className="h-8 border border-[var(--color-border-input)] bg-[var(--color-surface)] px-2 text-[12px] text-[var(--color-text)] placeholder-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </label>
      <div className="flex flex-wrap gap-1" aria-label="Common names">
        {COMMON_NAMES.map((common) => (
          <button
            key={common}
            type="button"
            onClick={() => {
              setName(common);
              setChoice(choiceForName(common));
              setError(null);
              inputRef.current?.focus();
            }}
            className="rounded bg-[var(--color-hover)] px-2 py-0.5 text-[11px] text-[var(--color-text-sec)] hover:text-[var(--color-text-bright)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            {common}
          </button>
        ))}
      </div>
      <div className="flex gap-1" role="group" aria-label="Structure type">
        {TYPE_CHOICES.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={choice === option.id}
            onClick={() => setChoice(option.id)}
            className={`flex-1 rounded py-1 text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              choice === option.id ? 'bg-blue-600 text-white' : 'bg-[var(--color-hover)] text-[var(--color-text-sec)]'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {error && (
        <div role="alert" className="text-[11px] text-red-400">
          {error}
        </div>
      )}
      <div className="flex items-center gap-2">
        <span
          className="h-3 w-3 rounded-sm"
          data-testid="quick-create-swatch"
          data-color={`${r},${g},${b}`}
          style={{ backgroundColor: `rgb(${r}, ${g}, ${b})` }}
          aria-hidden="true"
        />
        <span className="flex-1 text-[11px] text-[var(--color-text-sec)]">Colour follows the type</span>
        <button
          type="button"
          onClick={create}
          className="h-7 rounded bg-blue-600 px-3 text-[12px] font-semibold text-white hover:bg-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          Create and draw
        </button>
      </div>
    </div>
  );
}
