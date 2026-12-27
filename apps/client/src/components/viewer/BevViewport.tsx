import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type WheelEvent } from 'react';
import type { Structure } from '@contourlab/shared-types';
import { radiograph, silhouette, type BeamRaster } from '../../core/dose/beamAnatomy';
import { apertureAt, beamFrame, fieldHalfSize, frameLetters, leavesInField, rotateByCollimator, type Aperture } from '../../core/dose/beamsEyeView';
import { segmentsToPath } from '../../core/dose/doseSampling';
import { formatAngle } from '../../core/dose/rtplanSummary';
import { hasLoadedVoxels } from '../../core/rendering/threeDGeometry';
import { useStructureStore } from '../../core/store/structureStore';
import { useVolumeStore } from '../../core/store/volumeStore';
import { imagePositions } from '../../core/structures/volumeRefresh';
import { rgb } from '../dose/useDoseStructures';
import { useBeamView } from '../dose/useBeamView';

/** Raster points along the shorter side of the picture. */
const RASTER = 220;
/** Wheel travel for one step: a notch of a mouse wheel, and a deliberate stroke on a trackpad. */
const WHEEL_STEP = 40;
const VOXEL_POLL_MS = 300;
const NO_STRUCTURES: Structure[] = [];
const LETTER = 'pointer-events-none absolute bg-black/50 px-0.5 font-mono text-xs text-amber-200';

type Line = [number, number, number, number];

const path = (lines: Line[]) => lines.map(([x1, y1, x2, y2]) => `M${x1} ${y1}L${x2} ${y2}`).join('');

/** Ticks each cm and longer ones each 5 cm on both axes of the beam limiting device system, to the edge of the picture. */
function graticule(reach: number): Line[] {
  const lines: Line[] = [[-reach, 0, reach, 0], [0, -reach, 0, reach]];
  for (let mm = 10; mm < reach; mm += 10) {
    const half = mm % 50 === 0 ? 4 : 1.5;
    for (const at of [mm, -mm]) lines.push([at, -half, at, half], [-half, at, half, at]);
  }
  return lines;
}

function leafLines(aperture: Aperture, reach: number): Line[] {
  return aperture.leaves.flatMap((layer) =>
    leavesInField(layer, aperture).flatMap(({ low, high, a, b }) => {
      const lines: Line[] = [[a, low, a, high], [-reach, low, a, low], [-reach, high, a, high], [b, low, b, high], [b, low, reach, low], [b, high, reach, high]];
      return layer.axis === 'x' ? lines : lines.map(([x1, y1, x2, y2]): Line => [y1, x1, y2, x2]);
    })
  );
}

/** Jaw edges with their IEC names. A pair with one side missing is not drawn. */
function jaws({ jawsX, jawsY }: Aperture, reach: number): Array<{ name: string; line: Line; label: [number, number] }> {
  const [x1, x2] = jawsX ?? [-reach, reach];
  const [y1, y2] = jawsY ?? [-reach, reach];
  return [
    ...(jawsX ? [{ name: 'X1', line: [x1, y1, x1, y2] as Line, label: [x1, y2] as [number, number] }, { name: 'X2', line: [x2, y1, x2, y2] as Line, label: [x2, y1] as [number, number] }] : []),
    ...(jawsY ? [{ name: 'Y1', line: [x1, y1, x2, y1] as Line, label: [x1, y1] as [number, number] }, { name: 'Y2', line: [x1, y2, x2, y2] as Line, label: [x2, y2] as [number, number] }] : []),
  ];
}

/** The size of an element in CSS pixels, followed as it changes. */
function useSize() {
  const [element, ref] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 400, height: 300 });
  useEffect(() => {
    if (!element) return;
    const read = () => {
      const { width, height } = element.getBoundingClientRect();
      if (width > 0 && height > 0) setSize({ width, height });
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return { ref, size };
}

/** True once the voxels of the volume are there: they stream in without telling the store. */
function useVoxels(volume: Parameters<typeof hasLoadedVoxels>[0] | null): boolean {
  const [, setChecked] = useState(0);
  const isReady = volume !== null && hasLoadedVoxels(volume);
  useEffect(() => {
    if (!volume || isReady) return;
    const timer = setInterval(() => { if (hasLoadedVoxels(volume)) setChecked((n) => n + 1); }, VOXEL_POLL_MS);
    return () => clearInterval(timer);
  }, [volume, isReady]);
  return isReady;
}

/**
 * The beam's eye view (SRS-076): the beam chosen at one of its segments or control points as the source
 * sees it, over a radiograph and the outlines of the structures shown. The wheel and the arrow keys step.
 */
export default function BevViewport() {
  const view = useBeamView();
  const activeSeries = useVolumeStore((s) => s.loadedSeries.find((series) => series.seriesUID === s.activeSeriesUID) ?? null);
  const structures = useStructureStore(
    (s) => s.structureSets.find((set) => set.id === s.activeStructureSetId && set.referencedSeriesUID === activeSeries?.seriesUID)?.structures ?? NO_STRUCTURES
  );
  const { ref, size } = useSize();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wheel = useRef(0);
  const volume = activeSeries?.volume ?? null;
  const isLoaded = useVoxels(volume);

  const beam = view?.beam ?? null;
  const point = view?.steps[view.step]?.point ?? 0;
  const half = useMemo(() => (beam ? fieldHalfSize(beam) : 100), [beam]);
  const aperture = useMemo(() => (beam ? apertureAt(beam, point) : null), [beam, point]);
  const placed = useMemo(() => (beam ? beamFrame(beam, point, activeSeries?.series.patientPosition ?? '') : null), [beam, point, activeSeries]);
  const frame = placed?.ok ? placed.frame : null;

  const pxPerMm = Math.min(size.width, size.height) / (2 * half);
  const raster = useMemo<BeamRaster>(() => {
    const cellPx = Math.min(size.width, size.height) / RASTER;
    return { nx: Math.ceil(size.width / cellPx) + 1, ny: Math.ceil(size.height / cellPx) + 1, cell: (2 * half) / RASTER };
  }, [size, half]);
  const cellPx = raster.cell * pxPerMm;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !frame || !volume || !isLoaded) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const grey = radiograph(volume, frame, raster);
    const image = context.createImageData(raster.nx, raster.ny);
    grey.forEach((value, i) => image.data.set([value, value, value, 255], i * 4));
    context.putImageData(image, 0, 0);
  }, [frame, volume, isLoaded, raster]);

  const outlines = useMemo(() => {
    if (!frame || !activeSeries) return [];
    const positions = imagePositions(activeSeries).sort((a, b) => a - b);
    return structures
      .filter((s) => s.isVisible !== false && s.contours.length > 0)
      .map((s) => ({ id: s.id, name: s.name, color: rgb(s.color), d: segmentsToPath(silhouette(s, positions, activeSeries.volume.spacing[2], frame, raster)) }));
  }, [frame, activeSeries, structures, raster]);

  if (!view || !beam || !aperture) {
    return (
      <div className="absolute inset-0 z-20 flex items-center justify-center bg-black p-4 text-center text-xs text-[var(--color-text-sec)]" data-testid="bev-no-plan">
        No beam to show. Load a dose with its plan, or an RT Plan, from the repository.
      </div>
    );
  }

  const collimator = beam.controlPoints[point]?.collimator ?? null;
  const angle = collimator ?? 0;
  const reach = Math.hypot(size.width, size.height) / pxPerMm;
  const step = (by: number) => view.chooseStep(view.step + by);
  const onWheel = (event: WheelEvent) => {
    wheel.current += event.deltaY;
    if (Math.abs(wheel.current) < WHEEL_STEP) return;
    step(Math.sign(wheel.current));
    wheel.current = 0;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const by = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
    if (!by) return;
    event.preventDefault();
    event.stopPropagation();
    step(by);
  };
  const toScreen = (xb: number, yb: number): [number, number] => {
    const [u, v] = rotateByCollimator(xb, yb, angle);
    return [size.width / 2 + u * pxPerMm, size.height / 2 - v * pxPerMm];
  };
  const letters = frame ? frameLetters(frame) : null;
  const notes = [
    ...(placed && !placed.ok ? [`Anatomy not shown: ${placed.reason}`] : []),
    ...(collimator === null ? ['The plan gives no collimator angle; the field is drawn unturned.'] : []),
    ...aperture.problems,
    ...(beam.accessories.length > 0 ? [`Not drawn: ${beam.accessories.join(', ')}.`] : []),
  ];

  return (
    <div
      ref={ref}
      tabIndex={0}
      role="group"
      aria-label="Beam's eye view"
      onWheel={onWheel}
      onKeyDown={onKeyDown}
      className="absolute inset-0 z-20 select-none overflow-hidden bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
      data-testid="bev"
    >
      {frame ? <canvas ref={canvasRef} width={raster.nx} height={raster.ny} className="absolute left-1/2 top-1/2 h-full w-full -translate-x-1/2 -translate-y-1/2" /> : null}
      <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
        <g transform={`translate(${size.width / 2 - ((raster.nx - 1) / 2) * cellPx} ${size.height / 2 - ((raster.ny - 1) / 2) * cellPx}) scale(${cellPx})`}>
          {outlines.map(({ id, name, color, d }) => <path key={id} data-testid="bev-structure" data-structure={name} d={d} stroke={color} fill="none" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />)}
        </g>
        <g transform={`translate(${size.width / 2} ${size.height / 2}) scale(${pxPerMm} ${-pxPerMm}) rotate(${angle})`} fill="none" data-testid="bev-field">
          <path d={path(graticule(reach))} className="stroke-yellow-300 opacity-50" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          <path d={path(leafLines(aperture, reach))} className="stroke-blue-400 opacity-70" strokeWidth={1} vectorEffect="non-scaling-stroke" data-testid="bev-leaves" />
          <path d={path(jaws(aperture, reach).map(({ line }) => line))} className="stroke-yellow-300" strokeWidth={1} vectorEffect="non-scaling-stroke" data-testid="bev-jaws" />
          {aperture.outline ? <path d={path(aperture.outline)} className="stroke-yellow-300" strokeWidth={2} vectorEffect="non-scaling-stroke" data-testid="bev-aperture" /> : null}
        </g>
        {jaws(aperture, reach).map(({ name, line, label }) => {
          // Halfway along the jaw, pushed outward.
          const middle: [number, number] = [(line[0] + line[2]) / 2, (line[1] + line[3]) / 2];
          const push = 10 / pxPerMm;
          const at = name === 'X1' ? toScreen(label[0] - push, middle[1] + push) : name === 'X2' ? toScreen(label[0] + push, middle[1] + push) : name === 'Y1' ? toScreen(middle[0] + push, label[1] - push) : toScreen(middle[0] + push, label[1] + push);
          return <text key={name} x={at[0]} y={at[1]} textAnchor="middle" dominantBaseline="central" className="fill-yellow-200 stroke-black font-mono text-[11px] [paint-order:stroke]" strokeWidth={3}>{name}</text>;
        })}
      </svg>
      {letters ? (
        <>
          <span className={`${LETTER} left-1 top-1/2 -translate-y-1/2`} data-edge="left">{letters.left}</span>
          <span className={`${LETTER} right-1 top-1/2 -translate-y-1/2`} data-edge="right">{letters.right}</span>
          <span className={`${LETTER} left-1/2 top-1 -translate-x-1/2`} data-edge="top">{letters.top}</span>
          <span className={`${LETTER} bottom-1 left-1/2 -translate-x-1/2`} data-edge="bottom">{letters.bottom}</span>
        </>
      ) : null}
      <div className="pointer-events-none absolute left-1 top-1 bg-black/50 px-1 font-mono text-[11px] leading-4 text-orange-200" data-testid="bev-text">
        <div>{beam.name || `Beam ${beam.number ?? view.beamIndex + 1}`}</div>
        <div>G {formatAngle(beam.controlPoints[point]?.gantry ?? null)} C {formatAngle(collimator)} T {formatAngle(beam.controlPoints[point]?.couch ?? null)}</div>
        <div>{view.kind === 'segment' ? 'Segment' : 'Control point'} {view.step + 1} / {view.steps.length}</div>
      </div>
      {notes.length > 0 ? <div className="pointer-events-none absolute bottom-5 left-1 right-1 bg-black/50 px-1 text-[11px] text-yellow-400" data-testid="bev-notes">{notes.join(' ')}</div> : null}
    </div>
  );
}
