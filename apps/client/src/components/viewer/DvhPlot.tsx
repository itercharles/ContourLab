import { useEffect, useMemo } from 'react';
import { isPlotted } from '../../core/dose/dvh';
import { comparisonRefusal, curveDash, useDvhDoses } from '../../core/dose/dvhComparison';
import { goalMarkers } from '../../core/dose/dvhGoalMarkers';
import { isDvhResult, useDoseStore, type DvhEntry } from '../../core/store/doseStore';
import { rgb, useDoseStructures } from '../dose/useDoseStructures';
import DvhPlotChart, { type DvhCurve } from './DvhPlotChart';

/** What the curves cannot tell of a structure: that it has none, or that part of it is left out. */
function noteOf(entry: DvhEntry | undefined): string | null {
  if (!entry || ('status' in entry && entry.status === 'recomputing')) return 'recomputing…';
  if ('status' in entry) return entry.message;
  if (!isDvhResult(entry) || !entry.stats) return 'outside the dose';
  return entry.complete ? null : `incomplete, ${(entry.outsideFraction * 100).toFixed(1)}% outside the dose`;
}

/** The DVH view of the fourth viewport: curves, goals and dose cursor; the statistics are in the Plan stage (SRS-062). */
export default function DvhPlot() {
  const grid = useDoseStore((s) => s.grid);
  const referenceDoseGy = useDoseStore((s) => s.referenceDoseGy);
  const dvh = useDoseStore((s) => s.dvh);
  const goals = useDoseStore((s) => s.goals);
  const volumeUnit = useDoseStore((s) => s.volumeUnit);
  const dvhDoseUnit = useDoseStore((s) => s.dvhDoseUnit);
  const vdQueryGy = useDoseStore((s) => s.vdQueryGy);
  const doses = useDvhDoses();
  const refusal = useDoseStore(comparisonRefusal);
  const comparedMaxGy = useDoseStore((s) => (doses.length > 1 ? Math.max(s.first?.maxDoseGy ?? 0, s.second?.maxDoseGy ?? 0) : 0));
  const { gy: cursorGy, structureId: highlightedId } = useDoseStore((s) => s.dvhCursor);
  const structures = useDoseStructures();
  const plotted = useMemo(() => structures.filter(isPlotted), [structures]);
  // The pointer cannot leave a plot that is gone.
  useEffect(() => () => useDoseStore.getState().setDvhCursor(null, null), []);

  const curves: DvhCurve[] = useMemo(
    () =>
      plotted.flatMap(({ id, name, color }) =>
        doses.flatMap((dose) => {
          const entry = dose.dvh[id];
          if (!isDvhResult(entry) || !entry.stats) return [];
          return [{ id, name, dose: dose.name, isShown: dose.isShown, colour: rgb(color), result: entry }];
        })
      ),
    [doses, plotted]
  );
  const markers = useMemo(
    () => goalMarkers(goals, structures, curves.filter((c) => c.isShown).map((c) => c.id), dvh, referenceDoseGy),
    [goals, structures, curves, dvh, referenceDoseGy]
  );

  const notes = plotted.flatMap(({ id, name }) => {
    const [first, ...others] = doses.map((dose) => noteOf(dose.dvh[id]));
    if (others.length > 0 && first !== null && others.every((note) => note === first)) return [`${name} (both): ${first}`];
    return [first, ...others].flatMap((note, index) => {
      const dose = doses[index].name;
      return note === null ? [] : [`${name}${dose ? ` (${dose.toLowerCase()})` : ''}: ${note}`];
    });
  });
  if (refusal) notes.unshift(`Second dose not plotted: ${refusal}`);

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
  const maxGy = Math.max(grid.maxDoseGy, comparedMaxGy, ...curves.map((c) => c.result.curveDoseGy.at(-1) ?? 0), ...markers.map((m) => m.doseGy)) || 1;

  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-[var(--color-surface)] text-xs text-[var(--color-text)]" data-testid="dvh-plot">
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
            onCursor={store.setDvhCursor}
            onFix={(gy) => store.setVdQueryGy(Math.round(gy * 100) / 100)}
          />
          {curves.length === 0 ? (
            <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-12 text-center text-gray-400">
              {structures.length === 0 ? 'No structures on this image set.' : plotted.length === 0 ? 'Show a structure in the structure list to plot its DVH.' : 'No curve to plot yet.'}
            </p>
          ) : null}
        </div>
        {doses.length > 1 ? (
          <div className="flex shrink-0 gap-4 border-t border-[var(--color-border)] px-2 py-0.5 text-[11px] text-[var(--color-text-sec)]" data-testid="dvh-doses">
            {doses.map(({ name, label }) => (
              <span key={name} className="flex min-w-0 items-center gap-1.5" title={label}>
                <svg width={24} height={6} aria-hidden="true" className="shrink-0">
                  <line x1={0} x2={24} y1={3} y2={3} stroke="#e5e5e5" strokeWidth={1.5} strokeDasharray={curveDash(name === 'Second', false)} />
                </svg>
                <span className="truncate">{name}: {label}</span>
              </span>
            ))}
          </div>
        ) : null}
        {notes.length > 0 ? (
          <p className="shrink-0 truncate border-t border-[var(--color-border)] px-2 py-0.5 text-[11px] text-yellow-400" title={notes.join('\n')} data-testid="dvh-notes">
            {notes.join(' · ')}
          </p>
        ) : null}
      </div>
    </div>
  );
}
