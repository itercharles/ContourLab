import { useEffect, useMemo, useState } from 'react';
import { ViewportManager } from '../../core/rendering/ViewportManager';
import { beamAxes, clipLineToBox, projectAxis, type Point2, type Vec3 } from '../../core/dose/beamGeometry';
import { useDoseStore } from '../../core/store/doseStore';
import { useVolumeStore } from '../../core/store/volumeStore';
import { DoseErrorBoundary } from './DoseLayer';

interface BeamViewportLike {
  worldToCanvas: (worldPoint: Vec3) => Point2;
  getCamera: () => { focalPoint?: Vec3; viewPlaneNormal?: Vec3 };
}

interface BeamLayerProps {
  viewportId: string;
  viewportElement: HTMLDivElement | null;
}

type DrawnItem =
  | { kind: 'point'; key: string; label: string; inPlane: boolean; at: Point2 }
  | { kind: 'line'; key: string; label: string; inPlane: boolean; iso: Point2; ends: [Point2, Point2]; labelAt: Point2 };

// Far enough in from the edge to clear the orientation marker drawn at the middle of each edge.
const LABEL_INSET_PX = 22;
const LABEL_LINE_PX = 13;
const PROJECTION_MM = 100;

function viewportSize(viewportElement: HTMLDivElement): { width: number; height: number } {
  const rect = viewportElement.getBoundingClientRect();
  return { width: viewportElement.clientWidth || rect.width, height: viewportElement.clientHeight || rect.height };
}

/** Half the active volume's spacing along its index axis closest to the view normal (SWDD-026). */
function halfSliceSpacing(normal: Vec3): number {
  const state = useVolumeStore.getState();
  const volume = state.loadedSeries.find((series) => series.seriesUID === state.activeSeriesUID)?.volume;
  if (!volume) return 0.5;
  const cosines = volume.directionCosines;
  let best = 0;
  let bestDot = -1;
  for (let axis = 0; axis < 3; axis += 1) {
    const d = Math.abs(cosines[axis * 3] * normal[0] + cosines[axis * 3 + 1] * normal[1] + cosines[axis * 3 + 2] * normal[2]);
    if (d > bestDot) {
      bestDot = d;
      best = axis;
    }
  }
  return volume.spacing[best] / 2;
}

/** Text runs inward from the side of the view it sits on, so it never covers the edge marker. */
function labelAnchor(x: number, width: number): 'start' | 'middle' | 'end' {
  if (x > width * 0.6) return 'end';
  if (x < width * 0.4) return 'start';
  return 'middle';
}

/** A point moved toward the box centre so a label at a box edge stays inside the view. */
function inset(point: Point2, width: number, height: number): Point2 {
  const cx = width / 2;
  const cy = height / 2;
  const dx = cx - point[0];
  const dy = cy - point[1];
  const len = Math.hypot(dx, dy) || 1;
  return [point[0] + (dx / len) * LABEL_INSET_PX, point[1] + (dy / len) * LABEL_INSET_PX];
}

/**
 * The central axes of the plan's beams on one planar view, projected through the viewport's own
 * camera so they stay registered with the image (SYS-028, SRS-066, SWDD-026).
 */
function BeamLayerContent({ viewportId, viewportElement }: BeamLayerProps) {
  const plan = useDoseStore((s) => s.plan);
  const showBeams = useDoseStore((s) => s.showBeams);
  const imagePatientPosition = useVolumeStore(
    (s) => s.loadedSeries.find((series) => series.seriesUID === s.activeSeriesUID)?.series.patientPosition ?? ''
  );
  const [revision, setRevision] = useState(0);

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

  const axes = useMemo(
    () => (plan?.status === 'loaded' ? beamAxes(plan.plan, imagePatientPosition).axes : []),
    [plan, imagePatientPosition]
  );

  const drawing = useMemo(() => {
    void revision;
    if (!showBeams || axes.length === 0 || !viewportElement) return null;
    const viewport = ViewportManager.getRenderingEngine()?.getViewport(viewportId) as BeamViewportLike | undefined;
    const camera = viewport?.getCamera?.();
    if (!viewport || !camera?.focalPoint || !camera.viewPlaneNormal) return null;
    const box = viewportSize(viewportElement);
    if (box.width <= 0 || box.height <= 0) return null;
    const viewCamera = { focalPoint: camera.focalPoint, viewPlaneNormal: camera.viewPlaneNormal };
    const halfSlice = halfSliceSpacing(camera.viewPlaneNormal);
    const items = axes.flatMap((axis): DrawnItem[] => {
      const projected = projectAxis(axis, viewCamera, halfSlice);
      if (projected.kind === 'point') {
        const at = viewport.worldToCanvas(projected.at);
        return [{ kind: 'point', key: axis.key, label: axis.label, inPlane: projected.inPlane, at }];
      }
      const iso = viewport.worldToCanvas(projected.isocenter);
      const towardSource = viewport.worldToCanvas([
        projected.through[0] + projected.direction[0] * PROJECTION_MM,
        projected.through[1] + projected.direction[1] * PROJECTION_MM,
        projected.through[2] + projected.direction[2] * PROJECTION_MM,
      ]);
      const ends = clipLineToBox(iso, towardSource, box.width, box.height);
      if (!ends) return [];
      return [{ kind: 'line', key: axis.key, label: axis.label, inPlane: projected.inPlane, iso, ends, labelAt: inset(ends[1], box.width, box.height) }];
    });
    // Beams that project onto the same line would print their labels on top of each other: stack them.
    const placed: Point2[] = [];
    const stacked = items.map((item) => {
      if (item.kind !== 'line') return item;
      let at: Point2 = item.labelAt;
      while (placed.some((p) => Math.abs(p[0] - at[0]) < 40 && Math.abs(p[1] - at[1]) < LABEL_LINE_PX)) {
        at = [at[0], at[1] + LABEL_LINE_PX];
      }
      placed.push(at);
      return { ...item, labelAt: at };
    });
    return { box, items: stacked };
  }, [axes, showBeams, viewportElement, viewportId, revision]);

  if (!drawing || drawing.items.length === 0) return null;

  return (
    <svg
      className="pointer-events-none absolute inset-0 z-10 h-full w-full"
      viewBox={`0 0 ${drawing.box.width} ${drawing.box.height}`}
      data-testid="beam-layer"
      aria-label="Beams"
    >
      {drawing.items.map((item) =>
        item.kind === 'line' ? (
          <g key={item.key} className="stroke-amber-400 text-amber-400">
            <line
              data-testid="beam-axis"
              data-beam={item.label}
              data-in-plane={item.inPlane ? 'true' : 'false'}
              x1={item.ends[0][0]}
              y1={item.ends[0][1]}
              x2={item.ends[1][0]}
              y2={item.ends[1][1]}
              strokeWidth={1.5}
              strokeDasharray={item.inPlane ? undefined : '6 4'}
            />
            <path data-testid="beam-isocenter" d={`M ${item.iso[0] - 5} ${item.iso[1]} H ${item.iso[0] + 5} M ${item.iso[0]} ${item.iso[1] - 5} V ${item.iso[1] + 5}`} strokeWidth={1.5} />
            <text
              data-testid="beam-label"
              data-beam={item.label}
              x={item.labelAt[0]}
              y={item.labelAt[1]}
              textAnchor={labelAnchor(item.labelAt[0], drawing.box.width)}
              dominantBaseline="middle"
              className="fill-amber-300 stroke-black font-mono text-[11px]"
              strokeWidth={3}
              paintOrder="stroke"
            >
              {item.label}
            </text>
          </g>
        ) : (
          <g key={item.key} className="stroke-amber-400">
            <circle data-testid="beam-axis" data-beam={item.label} data-in-plane={item.inPlane ? 'true' : 'false'} cx={item.at[0]} cy={item.at[1]} r={4} fill="none" strokeWidth={1.5} strokeDasharray={item.inPlane ? undefined : '3 2'} />
            <text data-testid="beam-label" data-beam={item.label} x={item.at[0] + 7} y={item.at[1]} dominantBaseline="middle" className="fill-amber-300 stroke-black font-mono text-[11px]" strokeWidth={3} paintOrder="stroke">
              {item.label}
            </text>
          </g>
        )
      )}
    </svg>
  );
}

export default function BeamLayer(props: BeamLayerProps & { label: string }) {
  return (
    <DoseErrorBoundary label={props.label} subject="Beams">
      <BeamLayerContent viewportId={props.viewportId} viewportElement={props.viewportElement} />
    </DoseErrorBoundary>
  );
}
