import { Component, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ViewportManager } from '../../core/rendering/ViewportManager';
import { logClientDebug } from '../../core/debug/clientDebugLog';
import {
  createDoseSampler,
  DIFFERENCE_FLOOR_GY,
  differenceColour,
  doseColour,
  gridEdgeSegments,
  ISODOSE_COLOURS,
  isolineSegments,
  sampleDose,
  samplePlane,
  segmentsToPath,
  washColour,
} from '../../core/dose/doseSampling';
import { formatDifference, formatDose, largestDifference, percentBase, useDoseStore } from '../../core/store/doseStore';

interface PlanarViewportLike {
  canvasToWorld: (canvasPoint: [number, number]) => [number, number, number];
}

interface DoseLayerProps {
  viewportId: string;
  viewportElement: HTMLDivElement | null;
}

const LATTICE_STEP_PX = 2;
const WASH_SWATCHES = Array.from({ length: 12 }, (_, i) => `rgb(${doseColour(i / 11).join(', ')})`);
const DIFFERENCE_SWATCHES = Array.from({ length: 13 }, (_, i) => `rgb(${differenceColour((i - 6) / 6).join(', ')})`);

function viewportSize(viewportElement: HTMLDivElement): { width: number; height: number } {
  const rect = viewportElement.getBoundingClientRect();
  return { width: viewportElement.clientWidth || rect.width, height: viewportElement.clientHeight || rect.height };
}

/**
 * The loaded dose on one planar view: colour wash, isodose lines and the grid edge, sampled through
 * the viewport's own canvasToWorld so it stays registered with the image (SRS-060, SWDD-022).
 */
function DoseLayerContent({ viewportId, viewportElement }: DoseLayerProps) {
  const grid = useDoseStore((s) => s.grid);
  const referenceDoseGy = useDoseStore((s) => s.referenceDoseGy);
  const opacity = useDoseStore((s) => s.opacity);
  const thresholdFraction = useDoseStore((s) => s.thresholdFraction);
  const isodoseLevels = useDoseStore((s) => s.isodoseLevels);
  const [revision, setRevision] = useState(0);
  const [readout, setReadout] = useState<string | null>(null);
  const washRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!viewportElement) return;
    const update = () => setRevision((value) => value + 1);
    viewportElement.addEventListener('CORNERSTONE_IMAGE_RENDERED', update);
    viewportElement.addEventListener('CORNERSTONE_CAMERA_MODIFIED', update);
    return () => {
      viewportElement.removeEventListener('CORNERSTONE_IMAGE_RENDERED', update);
      viewportElement.removeEventListener('CORNERSTONE_CAMERA_MODIFIED', update);
    };
  }, [viewportElement]);

  const sampler = useMemo(() => (grid ? createDoseSampler(grid) : null), [grid]);

  const drawing = useMemo(() => {
    void revision;
    if (!grid || !sampler || !viewportElement) return null;
    const viewport = ViewportManager.getRenderingEngine()?.getViewport(viewportId) as PlanarViewportLike | undefined;
    if (!viewport) return null;
    const box = viewportSize(viewportElement);
    if (box.width <= 0 || box.height <= 0) return null;
    const plane = samplePlane(sampler, (p) => viewport.canvasToWorld(p), box.width, box.height, LATTICE_STEP_PX);
    const base = percentBase(grid, referenceDoseGy);
    // A difference is not a dose: no isodose lines (SRS-069 T2).
    const lines = grid.derived?.operation === 'difference' ? [] : isodoseLevels.map((level, index) => ({
      level,
      gy: (level / 100) * base.gy,
      colour: ISODOSE_COLOURS[index % ISODOSE_COLOURS.length],
      path: segmentsToPath(isolineSegments(plane, (level / 100) * base.gy)),
    }));
    return { box, plane, lines, edge: segmentsToPath(gridEdgeSegments(plane)), viewport };
  }, [grid, sampler, viewportElement, viewportId, revision, referenceDoseGy, isodoseLevels]);

  useEffect(() => {
    const canvas = washRef.current;
    if (!canvas || !drawing || !grid) return;
    const { plane, box } = drawing;
    canvas.width = Math.max(1, Math.round(box.width));
    canvas.height = Math.max(1, Math.round(box.height));
    const context = canvas.getContext('2d');
    if (!context) return;
    const image = new ImageData(plane.nx, plane.ny);
    for (let i = 0; i < plane.values.length; i += 1) {
      const colour = washColour(grid, plane.values[i], thresholdFraction);
      if (colour) image.data.set([colour[0], colour[1], colour[2], Math.round(opacity * 255)], i * 4);
    }
    const lattice = document.createElement('canvas');
    lattice.width = plane.nx;
    lattice.height = plane.ny;
    lattice.getContext('2d')?.putImageData(image, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingEnabled = true;
    context.drawImage(lattice, 0, 0, (plane.nx - 1) * plane.step, (plane.ny - 1) * plane.step);
  }, [drawing, grid, opacity, thresholdFraction]);

  // The readout uses the exact position under the pointer, not the lattice (SYS-024 T5).
  useEffect(() => {
    const panel = viewportElement?.parentElement;
    if (!panel || !grid || !sampler) {
      setReadout(null);
      return;
    }
    const onMove = (event: PointerEvent) => {
      const viewport = ViewportManager.getRenderingEngine()?.getViewport(viewportId) as PlanarViewportLike | undefined;
      if (!viewport || !viewportElement) return;
      const rect = viewportElement.getBoundingClientRect();
      const point: [number, number] = [event.clientX - rect.left, event.clientY - rect.top];
      const dose = sampleDose(sampler, viewport.canvasToWorld(point));
      const difference = grid.derived?.operation === 'difference';
      setReadout(dose === null ? 'Dose: outside dose' : difference ? `Difference: ${formatDifference(dose)}` : `Dose: ${formatDose(dose, referenceDoseGy)}`);
    };
    const onLeave = () => setReadout(null);
    panel.addEventListener('pointermove', onMove);
    panel.addEventListener('pointerleave', onLeave);
    return () => {
      panel.removeEventListener('pointermove', onMove);
      panel.removeEventListener('pointerleave', onLeave);
    };
  }, [grid, sampler, viewportElement, viewportId, referenceDoseGy]);

  if (!grid || !drawing) return null;
  const { box, lines, edge } = drawing;
  const isDifference = grid.derived?.operation === 'difference';
  const largest = isDifference ? largestDifference(grid) : 0;
  return (
    <div className="pointer-events-none absolute inset-0" data-testid="dose-layer">
      <canvas ref={washRef} data-testid="dose-wash" className="absolute inset-0 h-full w-full" />
      <svg
        className="absolute inset-0"
        width={box.width}
        height={box.height}
        data-testid="dose-isodoses"
      >
        <path d={edge} stroke="#e5e5e5" strokeWidth={1} strokeDasharray="4 3" fill="none" data-testid="dose-grid-edge" />
        {lines.map((line) => (
          <path
            key={line.level}
            d={line.path}
            stroke={line.colour}
            strokeWidth={1.5}
            fill="none"
            data-testid="isodose-line"
            data-level={line.level}
            data-dose-gy={line.gy.toFixed(4)}
          />
        ))}
      </svg>
      <div className="absolute right-1 top-7 bg-black/60 px-1.5 py-1 font-mono text-[11px] text-orange-200" data-testid="dose-legend">
        <div className="text-[10px] text-[var(--color-text-sec)]">{isDifference ? 'Difference (second − first, Gy)' : referenceDoseGy === null ? 'Isodose (Gy)' : `Isodose (% of ${referenceDoseGy.toFixed(2)} Gy)`}</div>
        {lines.map((line) => (
          <div key={line.level} className="flex items-center gap-1" data-testid="dose-legend-entry">
            <span className="inline-block h-0.5 w-3" style={{ backgroundColor: line.colour }} />
            <span>{referenceDoseGy === null ? `${line.gy.toFixed(2)} Gy (${line.level}% max)` : `${line.level}% (${line.gy.toFixed(2)} Gy)`}</span>
          </div>
        ))}
        {isDifference && largest < DIFFERENCE_FLOOR_GY ? (
          <div className="text-[10px]" data-testid="difference-legend-none">{`No difference of ${DIFFERENCE_FLOOR_GY} Gy or more`}</div>
        ) : isDifference ? (
          <>
            <div className="mt-1 flex h-1.5 w-32" aria-hidden="true">
              {DIFFERENCE_SWATCHES.map((colour, index) => <span key={index} className="flex-1" style={{ backgroundColor: colour }} />)}
            </div>
            <div className="flex w-32 justify-between whitespace-nowrap text-[10px]" data-testid="difference-legend-range">
              <span>{formatDifference(-largest)}</span>
              <span>{formatDifference(largest)}</span>
            </div>
          </>
        ) : (
          <>
            <div className="mt-1 flex h-1.5 w-24" aria-hidden="true">
              {WASH_SWATCHES.map((colour) => <span key={colour} className="flex-1" style={{ backgroundColor: colour }} />)}
            </div>
            <div className="flex w-24 justify-between text-[10px]">
              <span>{formatDose(thresholdFraction * grid.maxDoseGy, referenceDoseGy).split(' (')[0]}</span>
              <span>{formatDose(grid.maxDoseGy, referenceDoseGy).split(' (')[0]}</span>
            </div>
          </>
        )}
      </div>
      {readout ? (
        <div className="absolute bottom-6 right-2 bg-black/60 px-1.5 py-0.5 font-mono text-xs text-orange-200" data-testid="dose-readout">
          {readout}
        </div>
      ) : null}
    </div>
  );
}

interface BoundaryState {
  failed: boolean;
}

/** A failed dose layer says so, instead of looking like a view with no dose (SRS-060 T5, RCM-022). */
export class DoseErrorBoundary extends Component<{ children: ReactNode; label: string; subject?: string }, BoundaryState> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  componentDidCatch(err: unknown) {
    logClientDebug(this.props.subject ? 'beam-layer' : 'dose-layer', `${this.props.label}: ${err instanceof Error ? err.message : String(err)}`);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="absolute inset-x-1 top-8 z-20 flex items-center justify-between gap-2 border border-red-700 bg-red-950/90 px-2 py-1 text-xs text-red-200">
        <span>{this.props.subject ?? 'Dose'} cannot be shown in the {this.props.label.toLowerCase()} view.</span>
        <button
          type="button"
          className="shrink-0 border border-red-500 px-2 py-0.5 text-red-100 hover:bg-red-900"
          onClick={(e) => {
            e.stopPropagation();
            this.setState({ failed: false });
          }}
        >
          Retry
        </button>
      </div>
    );
  }
}

export default function DoseLayer(props: DoseLayerProps & { label: string }) {
  return (
    <DoseErrorBoundary label={props.label}>
      <DoseLayerContent viewportId={props.viewportId} viewportElement={props.viewportElement} />
    </DoseErrorBoundary>
  );
}
