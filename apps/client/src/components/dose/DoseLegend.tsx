import { DIFFERENCE_FLOOR_GY, differenceColour, doseColour, ISODOSE_COLOURS } from '../../core/dose/doseSampling';
import { formatDifference, formatDose, largestDifference, percentBase, useDoseStore } from '../../core/store/doseStore';

const WASH_SWATCHES = Array.from({ length: 12 }, (_, i) => `rgb(${doseColour(i / 11).join(', ')})`);
const DIFFERENCE_SWATCHES = Array.from({ length: 13 }, (_, i) => `rgb(${differenceColour((i - 6) / 6).join(', ')})`);

function Scale({ colours, from, to, testId }: { colours: string[]; from: string; to: string; testId?: string }) {
  return (
    <div className="mt-1">
      <svg viewBox={`0 0 ${colours.length} 1`} preserveAspectRatio="none" shapeRendering="crispEdges" className="block h-1.5 w-full" aria-hidden="true">
        {colours.map((colour, index) => <rect key={colour + index} x={index} width={1} height={1} fill={colour} />)}
      </svg>
      <div className="flex justify-between whitespace-nowrap text-[10px]" data-testid={testId}>
        <span>{from}</span>
        <span>{to}</span>
      </div>
    </div>
  );
}

/** What the colours of the dose shown mean, given once for all planar views (SRS-060). */
export default function DoseLegend({ className = '' }: { className?: string }) {
  const grid = useDoseStore((s) => s.grid);
  const referenceDoseGy = useDoseStore((s) => s.referenceDoseGy);
  const thresholdFraction = useDoseStore((s) => s.thresholdFraction);
  const isodoseLevels = useDoseStore((s) => s.isodoseLevels);
  if (!grid) return null;

  const isDifference = grid.derived?.operation === 'difference';
  const largest = isDifference ? largestDifference(grid) : 0;
  const base = percentBase(grid, referenceDoseGy).gy;
  const short = (gy: number) => formatDose(gy, referenceDoseGy).split(' (')[0];
  return (
    <div className={`font-mono text-[11px] text-orange-200 ${className}`} data-testid="dose-legend">
      <div className="text-[10px] text-[var(--color-text-sec)]">
        {isDifference ? 'Difference (second − first, Gy)' : referenceDoseGy === null ? 'Isodose (Gy)' : `Isodose (% of ${referenceDoseGy.toFixed(2)} Gy)`}
      </div>
      {isDifference ? null : (
        <div className="grid grid-cols-[auto_auto] justify-between gap-x-3">
          {isodoseLevels.map((level, index) => {
            const gy = (level / 100) * base;
            return (
              <div key={level} className="flex items-center gap-1 whitespace-nowrap" data-testid="dose-legend-entry">
                <svg width={12} height={2} aria-hidden="true" className="shrink-0"><rect width={12} height={2} fill={ISODOSE_COLOURS[index % ISODOSE_COLOURS.length]} /></svg>
                <span>{referenceDoseGy === null ? `${gy.toFixed(2)} Gy (${level}% max)` : `${level}% (${gy.toFixed(2)} Gy)`}</span>
              </div>
            );
          })}
        </div>
      )}
      {!isDifference ? (
        <Scale colours={WASH_SWATCHES} from={short(thresholdFraction * grid.maxDoseGy)} to={short(grid.maxDoseGy)} />
      ) : largest < DIFFERENCE_FLOOR_GY ? (
        <div className="text-[10px]" data-testid="difference-legend-none">{`No difference of ${DIFFERENCE_FLOOR_GY} Gy or more`}</div>
      ) : (
        <Scale colours={DIFFERENCE_SWATCHES} from={formatDifference(-largest)} to={formatDifference(largest)} testId="difference-legend-range" />
      )}
    </div>
  );
}
