import type { Structure } from '@contourlab/shared-types';
import { volumeAtLeast } from '../../core/dose/dvh';
import { isDvhResult, type DvhEntry } from '../../core/store/doseStore';
import { rgb } from '../dose/useDoseStructures';

const COLUMNS = [
  ['Min', 'min'], ['Max', 'max'], ['Mean', 'mean'], ['D98', 'd98'], ['D95', 'd95'], ['D50', 'd50'], ['D2', 'd2'],
] as const;

interface DvhPlotTableProps {
  structures: Structure[];
  selected: string[];
  dvh: Record<string, DvhEntry>;
  /** All statistics, or only the volume at the dose read. */
  full: boolean;
  percentOfGy: number | null;
  volumeUnit: 'percent' | 'cc';
  readGy: number | null;
  highlightedId: string | null;
  onHighlight: (id: string | null) => void;
  onToggle: (id: string) => void;
}

/** Every structure with its colour, a box to plot it, its volume at the dose read and, with room, its statistics (SRS-062). */
export default function DvhPlotTable({
  structures, selected, dvh, full, percentOfGy, volumeUnit, readGy, highlightedId, onHighlight, onToggle,
}: DvhPlotTableProps) {
  const dose = (gy: number) => (percentOfGy === null ? gy.toFixed(2) : ((gy / percentOfGy) * 100).toFixed(1));
  const doseUnit = percentOfGy === null ? 'Gy' : '%';
  const readLabel = readGy === null ? 'V' : `V ${dose(readGy)} ${doseUnit}`;

  const cells = (structure: Structure) => {
    const span = full ? COLUMNS.length + 2 : 1;
    if (!selected.includes(structure.id)) return <td colSpan={span} />;
    const entry = dvh[structure.id];
    if (!entry || ('status' in entry && entry.status === 'recomputing')) {
      return <td colSpan={span} className="px-1 text-right text-blue-400">Recomputing…</td>;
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
        {full ? <td className="px-1 text-right">{entry.insideVolumeCc.toFixed(2)}</td> : null}
        {full ? COLUMNS.map(([name, key]) => <td key={name} className="px-1 text-right" data-stat={name}>{dose(stats[key])}</td>) : null}
      </>
    );
  };

  return (
    <div className={`overflow-auto border-[var(--color-border)] ${full ? 'max-h-[40%] shrink-0 border-t' : 'w-48 shrink-0 border-l'}`} data-testid="dvh-legend">
      <table className="w-full text-[11px]" data-testid="dvh-view-table">
        <thead className="sticky top-0 bg-[var(--color-header)] text-[var(--color-text-muted)]">
          <tr>
            <th className="px-2 py-1 text-left font-normal">Structure</th>
            <th className="whitespace-nowrap px-1 text-right font-normal">{readLabel}</th>
            {full ? <th className="whitespace-nowrap px-1 text-right font-normal">Volume (cm³)</th> : null}
            {full ? COLUMNS.map(([name]) => <th key={name} className="whitespace-nowrap px-1 text-right font-normal">{name} ({doseUnit})</th>) : null}
          </tr>
        </thead>
        <tbody>
          {structures.map((structure) => {
            const entry = dvh[structure.id];
            const isPlotted = selected.includes(structure.id);
            const incomplete = isPlotted && isDvhResult(entry) && !entry.complete;
            return (
              <tr
                key={structure.id}
                data-testid={isPlotted ? 'dvh-legend-entry' : 'dvh-unplotted-entry'}
                data-structure={structure.name}
                className={`h-6 border-t border-[var(--color-border)] font-mono ${highlightedId === structure.id ? 'bg-[var(--color-hover)]' : ''}`}
                onMouseEnter={() => onHighlight(structure.id)}
                onMouseLeave={() => onHighlight(null)}
              >
                <td className={`px-2 font-sans ${full ? '' : 'max-w-0 w-full'}`}>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={isPlotted} onChange={() => onToggle(structure.id)} aria-label={`Plot ${structure.name}`} className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" />
                    <svg width={12} height={6} aria-hidden="true" className="shrink-0">
                      <line x1={0} x2={12} y1={3} y2={3} stroke={rgb(structure.color)} strokeWidth={3} strokeDasharray={incomplete ? '4 2' : undefined} />
                    </svg>
                    <span className={`flex min-w-0 ${full ? 'gap-1.5' : 'flex-col'}`}>
                      <span className="truncate" title={structure.name}>{structure.name}</span>
                      {incomplete ? <span className="text-yellow-400" title={`${(entry.outsideFraction * 100).toFixed(1)}% of the structure is outside the dose grid and left out.`}>incomplete</span> : null}
                    </span>
                  </label>
                </td>
                {cells(structure)}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
