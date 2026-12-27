import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DvhResult } from '@contourlab/shared-types';
import { curveDash } from '../../core/dose/dvhComparison';
import type { DvhGoalMarker } from '../../core/dose/dvhGoalMarkers';

const PAD = { left: 44, right: 12, top: 12, bottom: 32 };
const DEFAULT_SIZE = { width: 400, height: 300 };
const REACH_PX = 20;

export interface DvhCurve {
  /** The structure. */
  id: string;
  name: string;
  /** The dose when two are compared; the second is drawn dotted (SRS-079). */
  dose: 'First' | 'Second' | null;
  /** Whether it belongs to the dose shown, whose verdicts the goal marks carry. */
  isShown: boolean;
  colour: string;
  result: DvhResult;
}

interface DvhPlotChartProps {
  curves: DvhCurve[];
  markers: DvhGoalMarker[];
  maxGy: number;
  /** Gy that 100% stands for, or null for an axis in Gy. */
  percentOfGy: number | null;
  volumeUnit: 'percent' | 'cc';
  highlightedId: string | null;
  cursorGy: number | null;
  fixedGy: number | null;
  onCursor: (gy: number | null, nearestId: string | null) => void;
  onFix: (gy: number) => void;
}

function niceStep(range: number, count: number): number {
  const raw = range / count;
  const power = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / power;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * power;
}

function ticks(max: number, step: number): number[] {
  return Array.from({ length: Math.floor(max / step + 1e-9) + 1 }, (_, i) => i * step);
}

/** Volume fraction of a plot curve at a dose; the curve has equal dose steps from 0. */
function fractionAt(result: DvhResult, gy: number): number {
  const { curveDoseGy, curveVolumeFraction } = result;
  const last = curveDoseGy.length - 1;
  if (last < 1) return 0;
  const index = Math.round(gy / (curveDoseGy[last] / last));
  return index > last ? 0 : curveVolumeFraction[Math.max(0, index)];
}

/** The DVH curves drawn at the size of their container, with the clinical goals and a dose cursor (SRS-062). */
export default function DvhPlotChart({
  curves, markers, maxGy, percentOfGy, volumeUnit, highlightedId, cursorGy, fixedGy, onCursor, onFix,
}: DvhPlotChartProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(DEFAULT_SIZE);
  const [hover, setHover] = useState<{ x: number; y: number; text: string } | null>(null);

  useLayoutEffect(() => {
    const element = boxRef.current;
    if (!element) return;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      if (width > 0 && height > 0) setSize({ width: Math.floor(width), height: Math.floor(height) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const { width, height } = size;
  const plotW = Math.max(1, width - PAD.left - PAD.right);
  const plotH = Math.max(1, height - PAD.top - PAD.bottom);
  const maxVolume = volumeUnit === 'percent' ? 100 : Math.max(1e-6, ...curves.map((c) => c.result.insideVolumeCc));
  const shownDose = (gy: number) => (percentOfGy === null ? gy : (gy / percentOfGy) * 100);
  const volumeOf = (result: DvhResult, fraction: number) => fraction * (volumeUnit === 'percent' ? 100 : result.insideVolumeCc);
  const xOf = (gy: number) => PAD.left + (gy / maxGy) * plotW;
  const yOf = (volume: number) => PAD.top + plotH - (volume / maxVolume) * plotH;

  // One point per pixel column is all that can be seen of a curve that has one per 0.01 Gy.
  const lines = useMemo(
    () =>
      curves.map(({ result }) => {
        const scale = volumeUnit === 'percent' ? 100 : result.insideVolumeCc;
        const points: string[] = [];
        for (let column = 0; column <= plotW; column += 1) {
          const fraction = fractionAt(result, (column / plotW) * maxGy);
          points.push(`${PAD.left + column},${(PAD.top + plotH - ((fraction * scale) / maxVolume) * plotH).toFixed(1)}`);
          if (fraction === 0) break;
        }
        return points.join(' ');
      }),
    [curves, volumeUnit, plotW, plotH, maxGy, maxVolume]
  );

  const pointer = (event: React.PointerEvent<SVGSVGElement> | React.MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const inside = x >= PAD.left && x <= PAD.left + plotW && y >= PAD.top && y <= PAD.top + plotH;
    return inside ? { x, y, gy: ((x - PAD.left) / plotW) * maxGy } : null;
  };

  const leave = () => {
    setHover(null);
    onCursor(null, null);
  };

  const onMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const at = pointer(event);
    if (!at) {
      leave();
      return;
    }
    let best: { distance: number; id: string; x: number; y: number; text: string } | null = null;
    for (const curve of curves) {
      for (let x = Math.max(PAD.left, at.x - REACH_PX); x <= Math.min(PAD.left + plotW, at.x + REACH_PX); x += 1) {
        const gy = ((x - PAD.left) / plotW) * maxGy;
        const fraction = fractionAt(curve.result, gy);
        const y = yOf(volumeOf(curve.result, fraction));
        const distance = Math.hypot(x - at.x, y - at.y);
        if (distance > REACH_PX || (best && distance >= best.distance)) continue;
        const dose = percentOfGy === null ? `${gy.toFixed(2)} Gy` : `${shownDose(gy).toFixed(1)}%`;
        const volume = volumeUnit === 'percent' ? `${(fraction * 100).toFixed(1)}%` : `${volumeOf(curve.result, fraction).toFixed(2)} cm³`;
        best = { distance, id: curve.id, x, y, text: `${curve.name}${curve.dose ? ` (${curve.dose.toLowerCase()})` : ''}: ${dose}, ${volume}` };
      }
    }
    setHover(best);
    onCursor(at.gy, best?.id ?? null);
  };

  const maxDose = shownDose(maxGy);
  const doseStep = niceStep(maxDose, Math.max(3, plotW / 70));
  const volumeStep = niceStep(maxVolume, Math.max(3, plotH / 40));
  const doseUnit = percentOfGy === null ? 'Gy' : `% of ${percentOfGy.toFixed(2)} Gy`;

  return (
    <div ref={boxRef} className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-black">
      <svg
        width={width}
        height={height}
        className="absolute inset-0 cursor-crosshair"
        onPointerMove={onMove}
        onPointerLeave={leave}
        onClick={(event) => {
          const at = pointer(event);
          if (at) onFix(at.gy);
        }}
        role="img"
        aria-label="Dose-volume histogram"
      >
        {ticks(maxDose, doseStep).map((d) => {
          const x = xOf((d / maxDose) * maxGy);
          return (
            <g key={`x${d}`}>
              <line x1={x} x2={x} y1={PAD.top} y2={PAD.top + plotH} stroke="#2a2a2a" />
              <text x={x} y={height - 18} fill="#a0a0a0" fontSize={10} textAnchor="middle">{Number(d.toFixed(2))}</text>
            </g>
          );
        })}
        {ticks(maxVolume, volumeStep).map((v) => (
          <g key={`y${v}`}>
            <line x1={PAD.left} x2={PAD.left + plotW} y1={yOf(v)} y2={yOf(v)} stroke="#2a2a2a" />
            <text x={PAD.left - 4} y={yOf(v) + 3} fill="#a0a0a0" fontSize={10} textAnchor="end">{Number(v.toFixed(2))}</text>
          </g>
        ))}
        <rect x={PAD.left} y={PAD.top} width={plotW} height={plotH} fill="none" stroke="#4a4a4a" />
        <text x={PAD.left + plotW / 2} y={height - 5} fill="#a0a0a0" fontSize={11} textAnchor="middle" data-testid="dvh-dose-axis">Dose ({doseUnit})</text>
        <text x={11} y={PAD.top + plotH / 2} fill="#a0a0a0" fontSize={11} textAnchor="middle" transform={`rotate(-90 11 ${PAD.top + plotH / 2})`} data-testid="dvh-volume-axis">
          Volume ({volumeUnit === 'percent' ? '%' : 'cm³'})
        </text>
        {fixedGy !== null && fixedGy <= maxGy ? (
          <line x1={xOf(fixedGy)} x2={xOf(fixedGy)} y1={PAD.top} y2={PAD.top + plotH} stroke="#fdba74" strokeDasharray="2 3" data-testid="dvh-fixed-dose" />
        ) : null}
        {cursorGy !== null ? (
          <line x1={xOf(cursorGy)} x2={xOf(cursorGy)} y1={PAD.top} y2={PAD.top + plotH} stroke="#6b6b6b" data-testid="dvh-cursor" />
        ) : null}
        {curves.map((curve, index) => (
          <polyline
            key={`${curve.id}-${curve.dose}`}
            data-testid="dvh-curve"
            data-structure={curve.name}
            data-dose={curve.dose ?? undefined}
            data-incomplete={curve.result.complete ? 'false' : 'true'}
            data-highlighted={highlightedId === curve.id ? 'true' : 'false'}
            fill="none"
            stroke={curve.colour}
            strokeWidth={highlightedId === curve.id ? 3 : 1.5}
            opacity={highlightedId === null || highlightedId === curve.id ? 1 : 0.35}
            strokeDasharray={curveDash(curve.dose === 'Second', !curve.result.complete)}
            points={lines[index]}
          />
        ))}
        {markers.map((marker) => {
          const curve = curves.find((c) => c.isShown && c.id === marker.structureId);
          if (!curve) return null;
          const x = xOf(marker.doseGy);
          const y = yOf(volumeOf(curve.result, marker.volumeFraction));
          const up = marker.comparison === 'at-least' ? -1 : 1;
          const verdict = marker.status === 'pass' ? 'pass' : marker.status === 'fail' ? 'fail' : 'not evaluated';
          return (
            <g key={marker.goalId} data-testid="dvh-goal" data-goal={marker.label} data-status={marker.status} data-comparison={marker.comparison}>
              <title>{`${curve.name} ${marker.label}${curve.dose ? ` (${curve.dose.toLowerCase()} dose)` : ''}: ${verdict}`}</title>
              <polygon points={`${x - 5},${y - up * 4} ${x + 5},${y - up * 4} ${x},${y + up * 5}`} fill={marker.status === 'pass' ? curve.colour : '#000000'} stroke={curve.colour} strokeWidth={1.5} />
              {marker.status === 'fail' ? <path d={`M${x - 8},${y - 8}L${x + 8},${y + 8}M${x + 8},${y - 8}L${x - 8},${y + 8}`} stroke="#ef4444" strokeWidth={1.5} /> : null}
            </g>
          );
        })}
        {hover ? <circle cx={hover.x} cy={hover.y} r={3} fill="#e5e5e5" /> : null}
      </svg>
      {hover ? (
        <div className="pointer-events-none absolute right-3 top-3 bg-black/70 px-1.5 py-0.5 font-mono text-orange-200" data-testid="dvh-hover">{hover.text}</div>
      ) : null}
    </div>
  );
}
