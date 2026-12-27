import type { Structure } from '@contourlab/shared-types';
import { isPlotted, volumeAtLeast } from '../../core/dose/dvh';
import { isDvhResult, useDoseStore } from '../../core/store/doseStore';
import { rgb, useDoseStructures } from '../dose/useDoseStructures';

const COLUMNS = [
  ['Min', 'min'], ['Max', 'max'], ['Mean', 'mean'], ['D98', 'd98'], ['D95', 'd95'], ['D50', 'd50'], ['D2', 'd2'],
] as const;

/** The dose statistics of the structures shown, with the volume at the dose read in the DVH plot or entered (SRS-061, SRS-062). */
export default function DvhPlotTable() {
  const dvh = useDoseStore((s) => s.dvh);
  const volumeUnit = useDoseStore((s) => s.volumeUnit);
  const percentOfGy = useDoseStore((s) => (s.dvhDoseUnit === 'percent' ? s.referenceDoseGy : null));
  const readGy = useDoseStore((s) => s.dvhCursor.gy ?? s.vdQueryGy);
  const highlightedId = useDoseStore((s) => s.dvhCursor.structureId);
  const structures = useDoseStructures().filter(isPlotted);
  const highlight = (id: string | null) => useDoseStore.getState().setDvhCursor(null, id);
  if (structures.length === 0) return <p className="px-2 py-1 text-[var(--color-text-muted)]">Show a structure in the structure list to see its statistics.</p>;
  const dose = (gy: number) => (percentOfGy === null ? gy.toFixed(2) : ((gy / percentOfGy) * 100).toFixed(1));
  const doseUnit = percentOfGy === null ? 'Gy' : '%';
  const readLabel = readGy === null ? 'V' : `V ${dose(readGy)} ${doseUnit}`;

  const cells = (structure: Structure) => {
    const span = COLUMNS.length + 2;
    const entry = dvh[structure.id];
    if (!entry || ('status' in entry && entry.status === 'recomputing')) {
      return <td colSpan={span} className="px-1 text-right text-blue-400" data-testid="dvh-recomputing">Recomputing…</td>;
    }
    if ('status' in entry) return <td colSpan={span} className="truncate px-1 text-right text-red-400" title={entry.message}>{entry.message}</td>;
    if (!isDvhResult(entry) || !entry.stats) {
      return <td colSpan={span} className="truncate px-1 text-right text-yellow-400" title="No part of the structure is inside the dose grid.">Outside the dose</td>;
    }
    const { stats } = entry;
    const cc = readGy === null ? null : volumeAtLeast(entry, readGy);
    const read = cc === null ? '–' : volumeUnit === 'percent' ? `${((cc / entry.insideVolumeCc) * 100).toFixed(1)}%` : `${cc.toFixed(2)} cm³`;
    return (
      <>
        <td className="px-1 text-right" data-testid="dvh-read">{read}</td>
        <td className="px-1 text-right">{entry.insideVolumeCc.toFixed(2)}</td>
        {COLUMNS.map(([name, key]) => <td key={name} className="px-1 text-right" data-stat={name}>{dose(stats[key])}</td>)}
      </>
    );
  };

  return (
    <table className="w-full text-[11px]" data-testid="dvh-view-table">
      <thead className="sticky top-0 bg-[var(--color-header)] text-[var(--color-text-muted)]">
        <tr>
          <th className="px-2 py-1 text-left font-normal">Structure</th>
          <th className="whitespace-nowrap px-1 text-right font-normal">{readLabel}</th>
          <th className="whitespace-nowrap px-1 text-right font-normal">Volume (cm³)</th>
          {COLUMNS.map(([name]) => <th key={name} className="whitespace-nowrap px-1 text-right font-normal">{name} ({doseUnit})</th>)}
        </tr>
      </thead>
      <tbody>
        {structures.map((structure) => {
          const entry = dvh[structure.id];
          const incomplete = isDvhResult(entry) && !entry.complete;
          return (
            <tr
              key={structure.id}
              data-testid="dvh-view-row"
              data-structure={structure.name}
              className={`h-6 border-t border-[var(--color-border)] font-mono ${highlightedId === structure.id ? 'bg-[var(--color-hover)]' : ''}`}
              onMouseEnter={() => highlight(structure.id)}
              onMouseLeave={() => highlight(null)}
            >
              <td className="whitespace-nowrap px-2 font-sans">
                <span className="flex items-center gap-1.5">
                  <svg width={12} height={6} aria-hidden="true" className="shrink-0">
                    <line x1={0} x2={12} y1={3} y2={3} stroke={rgb(structure.color)} strokeWidth={3} strokeDasharray={incomplete ? '4 2' : undefined} />
                  </svg>
                  <span className="max-w-48 truncate" title={structure.name}>{structure.name}</span>
                </span>
                {incomplete ? <span className="block text-yellow-400" data-testid="dvh-incomplete">incomplete, {(entry.outsideFraction * 100).toFixed(1)}% outside the dose</span> : null}
              </td>
              {cells(structure)}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
