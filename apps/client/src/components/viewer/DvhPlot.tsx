import { useMemo, useState } from 'react';
import { isPlotted } from '../../core/dose/dvh';
import { goalMarkers } from '../../core/dose/dvhGoalMarkers';
import { isDvhResult, useDoseStore, type DvhEntry } from '../../core/store/doseStore';
import { useUIStore } from '../../core/store/uiStore';
import { rgb, useDoseStructures } from '../dose/useDoseStructures';
import DvhPlotChart, { type DvhCurve } from './DvhPlotChart';
import DvhPlotTable from './DvhPlotTable';

interface Choice<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
  title?: string;
}

function Units<T extends string>({ name, choices, value, onChange }: { name: string; choices: Choice<T>[]; value: T; onChange: (value: T) => void }) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label={`${name} unit`}>
      <span>{name}</span>
      <div className="flex">
        {choices.map((choice) => (
          <button
            key={choice.value}
            type="button"
            aria-pressed={value === choice.value}
            disabled={choice.disabled}
            title={choice.title}
            onClick={() => onChange(choice.value)}
            className={`border border-[var(--color-border)] px-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40 ${value === choice.value ? 'bg-blue-600 text-white' : 'hover:bg-[var(--color-hover)]'}`}
          >
            {choice.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** What the curves cannot tell of a structure: that it has none, or that part of it is left out. */
function noteOf(entry: DvhEntry | undefined): string | null {
  if (!entry || ('status' in entry && entry.status === 'recomputing')) return 'recomputing…';
  if ('status' in entry) return entry.message;
  if (!isDvhResult(entry) || !entry.stats) return 'outside the dose';
  return entry.complete ? null : `incomplete, ${(entry.outsideFraction * 100).toFixed(1)}% outside the dose`;
}

/** The DVH view of the fourth viewport: curves, goals and dose cursor, above the statistics when it is large (SRS-062). */
export default function DvhPlot() {
  const grid = useDoseStore((s) => s.grid);
  const referenceDoseGy = useDoseStore((s) => s.referenceDoseGy);
  const dvh = useDoseStore((s) => s.dvh);
  const goals = useDoseStore((s) => s.goals);
  const volumeUnit = useDoseStore((s) => s.volumeUnit);
  const dvhDoseUnit = useDoseStore((s) => s.dvhDoseUnit);
  const vdQueryGy = useDoseStore((s) => s.vdQueryGy);
  const isLarge = useUIStore((s) => s.maximizedViewport === 'FOURTH');
  const structures = useDoseStructures();
  const plotted = useMemo(() => structures.filter(isPlotted), [structures]);
  const [cursorGy, setCursorGy] = useState<number | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const curves: DvhCurve[] = useMemo(
    () =>
      plotted.flatMap(({ id, name, color }) => {
        const entry = dvh[id];
        if (!isDvhResult(entry) || !entry.stats) return [];
        return [{ id, name, colour: rgb(color), result: entry }];
      }),
    [dvh, plotted]
  );
  const markers = useMemo(
    () => goalMarkers(goals, structures, curves.map((c) => c.id), dvh, referenceDoseGy),
    [goals, structures, curves, dvh, referenceDoseGy]
  );

  const notes = plotted.flatMap(({ id, name }) => {
    const note = noteOf(dvh[id]);
    return note === null ? [] : [`${name}: ${note}`];
  });

  if (!grid) return null;
  if (grid.derived?.operation === 'difference') {
    return (
      <div className="absolute inset-0 z-20 flex items-center justify-center bg-[var(--color-surface)] px-4 text-center text-xs text-[var(--color-text-muted)]" data-testid="dvh-not-available">
        DVH is not available for a difference: it is not a dose.
      </div>
    );
  }

  const store = useDoseStore.getState();
  const percentOfGy = dvhDoseUnit === 'percent' ? referenceDoseGy : null;
  const maxGy = Math.max(grid.maxDoseGy, ...curves.map((c) => c.result.curveDoseGy.at(-1) ?? 0), ...markers.map((m) => m.doseGy)) || 1;

  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-[var(--color-surface)] text-xs text-[var(--color-text)]" data-testid="dvh-plot">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--color-border)] px-2 py-1 text-[11px] text-[var(--color-text-sec)]">
        <Units
          name="Dose"
          value={percentOfGy === null ? 'Gy' : 'percent'}
          onChange={store.setDvhDoseUnit}
          choices={[
            { value: 'Gy', label: 'Gy' },
            { value: 'percent', label: '% ref', disabled: referenceDoseGy === null, title: referenceDoseGy === null ? 'Set a reference dose in the dose panel' : undefined },
          ]}
        />
        <Units name="Volume" value={volumeUnit} onChange={store.setVolumeUnit} choices={[{ value: 'percent', label: '%' }, { value: 'cc', label: 'cm³' }]} />
        {vdQueryGy !== null ? (
          <button type="button" onClick={() => store.setVdQueryGy(null)} className="border border-[var(--color-border)] px-1.5 hover:bg-[var(--color-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
            Clear {vdQueryGy.toFixed(2)} Gy line
          </button>
        ) : (
          <span className="text-[var(--color-text-muted)]">Click the plot to keep a dose line</span>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="relative flex min-h-0 min-w-0 flex-1">
          <DvhPlotChart
            curves={curves}
            markers={markers}
            maxGy={maxGy}
            percentOfGy={percentOfGy}
            volumeUnit={volumeUnit}
            highlightedId={highlightedId}
            cursorGy={cursorGy}
            fixedGy={vdQueryGy}
            onCursor={(gy, nearestId) => { setCursorGy(gy); setHighlightedId(nearestId); }}
            onFix={(gy) => store.setVdQueryGy(Math.round(gy * 100) / 100)}
          />
          {curves.length === 0 ? (
            <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-12 text-center text-gray-400">
              {structures.length === 0 ? 'No structures on this image set.' : plotted.length === 0 ? 'Show a structure in the structure list to plot its DVH.' : 'No curve to plot yet.'}
            </p>
          ) : null}
        </div>
        {isLarge && plotted.length > 0 ? (
          <DvhPlotTable
            structures={plotted}
            dvh={dvh}
            percentOfGy={percentOfGy}
            volumeUnit={volumeUnit}
            readGy={cursorGy ?? vdQueryGy}
            highlightedId={highlightedId}
            onHighlight={setHighlightedId}
          />
        ) : null}
        {!isLarge && notes.length > 0 ? (
          <p className="shrink-0 truncate border-t border-[var(--color-border)] px-2 py-0.5 text-[11px] text-yellow-400" title={notes.join('\n')} data-testid="dvh-notes">
            {notes.join(' · ')}
          </p>
        ) : null}
      </div>
    </div>
  );
}
