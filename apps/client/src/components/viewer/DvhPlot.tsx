import { useMemo, useRef, useState } from 'react';
import type { DvhResult } from '@contourlab/shared-types';
import { isDvhResult, useDoseStore } from '../../core/store/doseStore';
import { rgb, useDoseStructures } from '../dose/useDoseStructures';

const WIDTH = 400;
const HEIGHT = 300;
const PAD = { left: 44, right: 12, top: 12, bottom: 32 };
const PLOT_W = WIDTH - PAD.left - PAD.right;
const PLOT_H = HEIGHT - PAD.top - PAD.bottom;

interface Curve {
  id: string;
  name: string;
  colour: string;
  result: DvhResult;
}

function niceStep(range: number): number {
  const raw = range / 5;
  const power = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / power;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * power;
}

/** Cumulative DVH of the selected structures in the fourth viewport (SRS-062). */
export default function DvhPlot() {
  const grid = useDoseStore((s) => s.grid);
  const referenceDoseGy = useDoseStore((s) => s.referenceDoseGy);
  const selected = useDoseStore((s) => s.selectedStructureIds);
  const dvh = useDoseStore((s) => s.dvh);
  const volumeUnit = useDoseStore((s) => s.volumeUnit);
  const structures = useDoseStructures();
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<{ x: number; y: number; text: string } | null>(null);

  const curves: Curve[] = useMemo(
    () =>
      selected.flatMap((id) => {
        const entry = dvh[id];
        const structure = structures.find((s) => s.id === id);
        if (!structure || !isDvhResult(entry) || !entry.stats) return [];
        return [{ id, name: structure.name, colour: rgb(structure.color), result: entry }];
      }),
    [selected, dvh, structures]
  );

  if (!grid) return null;
  if (grid.derived?.operation === 'difference') {
    return (
      <div className="absolute inset-0 z-20 flex items-center justify-center bg-[var(--color-surface)] px-4 text-center text-xs text-[var(--color-text-muted)]" data-testid="dvh-not-available">
        DVH is not available for a difference: it is not a dose.
      </div>
    );
  }
  const percentDose = referenceDoseGy !== null;
  const toDose = (gy: number) => (percentDose ? (gy / (referenceDoseGy as number)) * 100 : gy);
  const doseUnit = percentDose ? `% of ${(referenceDoseGy as number).toFixed(2)} Gy` : 'Gy';
  const maxGy = Math.max(grid.maxDoseGy, ...curves.map((c) => c.result.curveDoseGy.at(-1) ?? 0));
  const maxDose = toDose(maxGy) || 1;
  const maxVolume = volumeUnit === 'percent' ? 100 : Math.max(1e-6, ...curves.map((c) => c.result.insideVolumeCc));
  const volumeOf = (c: Curve, fraction: number) => (volumeUnit === 'percent' ? fraction * 100 : fraction * c.result.insideVolumeCc);
  const sx = (dose: number) => PAD.left + (dose / maxDose) * PLOT_W;
  const sy = (volume: number) => PAD.top + PLOT_H - (volume / maxVolume) * PLOT_H;
  const doseStep = niceStep(maxDose);
  const volumeStep = niceStep(maxVolume);

  const onMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg || curves.length === 0) return;
    const rect = svg.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / (rect.width || WIDTH)) * WIDTH;
    const py = ((event.clientY - rect.top) / (rect.height || HEIGHT)) * HEIGHT;
    let best: { distance: number; x: number; y: number; text: string } | null = null;
    for (const curve of curves) {
      const { curveDoseGy, curveVolumeFraction } = curve.result;
      for (let i = 0; i < curveDoseGy.length; i += 1) {
        const x = sx(toDose(curveDoseGy[i]));
        const y = sy(volumeOf(curve, curveVolumeFraction[i]));
        const distance = (x - px) ** 2 + (y - py) ** 2;
        if (!best || distance < best.distance) {
          const dose = percentDose ? `${toDose(curveDoseGy[i]).toFixed(1)}%` : `${curveDoseGy[i].toFixed(2)} Gy`;
          const volume = volumeUnit === 'percent' ? `${(curveVolumeFraction[i] * 100).toFixed(1)}%` : `${volumeOf(curve, curveVolumeFraction[i]).toFixed(2)} cm³`;
          best = { distance, x, y, text: `${curve.name}: ${dose}, ${volume}` };
        }
      }
    }
    setHover(best && best.distance <= 400 ? { x: best.x, y: best.y, text: best.text } : null);
  };

  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-black pt-12 text-xs" data-testid="dvh-plot">
      <div className="flex items-center gap-2 px-2 text-[11px] text-[var(--color-text-sec)]">
        <span>Volume</span>
        {(['percent', 'cc'] as const).map((unit) => (
          <button
            key={unit}
            type="button"
            aria-pressed={volumeUnit === unit}
            onClick={() => useDoseStore.getState().setVolumeUnit(unit)}
            className={`border border-[var(--color-border)] px-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${volumeUnit === unit ? 'bg-blue-600 text-white' : 'hover:bg-[var(--color-hover)]'}`}
          >
            {unit === 'percent' ? '%' : 'cm³'}
          </button>
        ))}
      </div>
      {curves.length === 0 ? (
        <p className="px-2 py-4 text-[var(--color-text-muted)]">Select structures in the dose panel to plot their DVH.</p>
      ) : null}
      <svg ref={svgRef} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="min-h-0 w-full flex-1" onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label="Dose-volume histogram">
        <rect x={PAD.left} y={PAD.top} width={PLOT_W} height={PLOT_H} fill="none" stroke="#3a3a3a" />
        {Array.from({ length: Math.floor(maxDose / doseStep) + 1 }, (_, i) => i * doseStep).map((d) => (
          <g key={`x${d}`}>
            <line x1={sx(d)} x2={sx(d)} y1={PAD.top} y2={PAD.top + PLOT_H} stroke="#2a2a2a" />
            <text x={sx(d)} y={HEIGHT - 18} fill="#a0a0a0" fontSize={9} textAnchor="middle">{Number(d.toFixed(2))}</text>
          </g>
        ))}
        {Array.from({ length: Math.floor(maxVolume / volumeStep) + 1 }, (_, i) => i * volumeStep).map((v) => (
          <g key={`y${v}`}>
            <line x1={PAD.left} x2={PAD.left + PLOT_W} y1={sy(v)} y2={sy(v)} stroke="#2a2a2a" />
            <text x={PAD.left - 4} y={sy(v) + 3} fill="#a0a0a0" fontSize={9} textAnchor="end">{Number(v.toFixed(2))}</text>
          </g>
        ))}
        <text x={PAD.left + PLOT_W / 2} y={HEIGHT - 4} fill="#a0a0a0" fontSize={10} textAnchor="middle" data-testid="dvh-dose-axis">Dose ({doseUnit})</text>
        <text x={10} y={PAD.top + PLOT_H / 2} fill="#a0a0a0" fontSize={10} textAnchor="middle" transform={`rotate(-90 10 ${PAD.top + PLOT_H / 2})`} data-testid="dvh-volume-axis">
          Volume ({volumeUnit === 'percent' ? '%' : 'cm³'})
        </text>
        {curves.map((curve) => (
          <polyline
            key={curve.id}
            data-testid="dvh-curve"
            data-structure={curve.name}
            data-incomplete={curve.result.complete ? 'false' : 'true'}
            fill="none"
            stroke={curve.colour}
            strokeWidth={1.5}
            strokeDasharray={curve.result.complete ? undefined : '5 3'}
            points={curve.result.curveDoseGy.map((gy, i) => `${sx(toDose(gy)).toFixed(1)},${sy(volumeOf(curve, curve.result.curveVolumeFraction[i])).toFixed(1)}`).join(' ')}
          />
        ))}
        {hover ? <circle cx={hover.x} cy={hover.y} r={3} fill="#e5e5e5" /> : null}
      </svg>
      {hover ? (
        <div className="pointer-events-none absolute right-2 top-12 bg-black/70 px-1.5 py-0.5 font-mono text-orange-200" data-testid="dvh-hover">{hover.text}</div>
      ) : null}
      <div className="flex flex-wrap gap-x-3 px-2 pb-1 text-[11px]" data-testid="dvh-legend">
        {curves.map((curve) => (
          <span key={curve.id} className="flex items-center gap-1" data-testid="dvh-legend-entry">
            <svg width={14} height={4} aria-hidden="true"><line x1={0} x2={14} y1={2} y2={2} stroke={curve.colour} strokeWidth={2} strokeDasharray={curve.result.complete ? undefined : '4 2'} /></svg>
            {curve.name}{curve.result.complete ? '' : ' (incomplete)'}
          </span>
        ))}
      </div>
    </div>
  );
}
