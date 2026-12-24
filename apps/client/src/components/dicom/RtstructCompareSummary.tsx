import {
  OUTLINE_TOLERANCE_MM,
  VOLUME_TOLERANCE_CC,
  type StructureComparisonRow,
  type StructureSetComparison,
} from '../../core/structures/structureSetCompare';

export interface RtstructComparisonState {
  label: string;
  summary: StructureSetComparison;
  workspaceRows: boolean;
}

export default function RtstructCompareSummary({
  comparison,
  onSelectRow,
  onClear,
}: {
  comparison: RtstructComparisonState;
  onSelectRow: (row: StructureComparisonRow) => void;
  onClear: () => void;
}) {
  const changedRows = comparison.summary.rows
    .filter((row) => row.status !== 'unchanged');

  return (
    <div className="border-t border-[var(--color-border)] pt-1.5" data-testid="rtstruct-compare">
      <div className="flex items-center gap-2">
        <span className="rounded bg-[var(--color-elevated)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-[var(--color-text-sec)]">
          RTSS Compare
        </span>
        <p className="min-w-0 flex-1 truncate text-[12px] text-[var(--color-text)]" title={comparison.label}>
          {comparison.label}
        </p>
        <button
          type="button"
          aria-label="Clear comparison"
          onClick={onClear}
          className="text-[11px] text-[var(--color-text-muted)] hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          Clear
        </button>
      </div>
      <p className="mt-1 text-[11px] text-[var(--color-text-sec)]">
        +{comparison.summary.addedCount} / -{comparison.summary.removedCount} / Δ{comparison.summary.changedCount}
      </p>
      {changedRows.length === 0 ? (
        <p className="mt-1 text-[11px] text-[var(--color-text-muted)]">
          No ROI differs by more than {OUTLINE_TOLERANCE_MM} mm or {VOLUME_TOLERANCE_CC} cc.
        </p>
      ) : (
        <div className="mt-1 space-y-0.5">
          {changedRows.map((row) => (
            <button
              key={row.key}
              type="button"
              onClick={() => onSelectRow(row)}
              disabled={!comparison.workspaceRows || !row.currentStructureId}
              className="flex w-full items-center gap-2 truncate rounded px-1 py-0.5 text-left text-[11px] text-[var(--color-text-sec)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
              title={
                !comparison.workspaceRows
                  ? `${row.name}: difference between two repository versions`
                  : row.currentStructureId
                    ? `Open ${row.name} in contour review`
                    : `${row.name} is not present in the active workspace`
              }
            >
              <span className="min-w-0 flex-1 truncate">
                <span className="font-semibold text-[var(--color-text)]">{row.name}</span>
                {' '}
                {row.status}
                {' · '}
                Δvol {row.volumeDeltaCc === undefined ? 'unknown' : `${row.volumeDeltaCc.toFixed(1)} cc`}
                {' · '}
                Δslices {row.sliceDelta >= 0 ? '+' : ''}{row.sliceDelta}
                {row.outlineDistanceMm > OUTLINE_TOLERANCE_MM ? ` · outline ${row.outlineDistanceMm.toFixed(1)} mm` : ''}
                {row.otherContoursDiffer ? ' · points, lines or non-axial outlines differ' : ''}
                {row.typeChange ? ` · ${row.typeChange}` : ''}
              </span>
              {row.targetSlicePosition !== undefined ? (
                <span className="font-mono text-[10px] text-[var(--color-text-muted)]">
                  z={row.targetSlicePosition.toFixed(1)}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

