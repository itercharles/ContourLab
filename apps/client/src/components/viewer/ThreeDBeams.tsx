import { useEffect, useMemo, useState } from 'react';
import type { Volume } from '@contourlab/shared-types';
import { beamAxes, type Vec3 } from '../../core/dose/beamGeometry';
import { apertureAt, beamFrame, rotateByCollimator } from '../../core/dose/beamsEyeView';
import type { ThreeDScene } from '../../core/rendering/threeDScene';
import { useDoseStore } from '../../core/store/doseStore';
import { useBeamView } from '../dose/useBeamView';

type Point = [number, number];

interface DrawnBeam {
  key: string;
  label: string;
  source: Point;
  isocenter: Point;
}

/** The field of the beam chosen, at its step: a frame at the isocenter, one on the entry side and the edges between. */
interface Field {
  label: string;
  axis: [Vec3, Vec3];
  lines: Array<[Vec3, Vec3]>;
}

interface ThreeDBeamsProps {
  scene: Pick<ThreeDScene, 'projectSegment' | 'onCameraChange'> | null;
  volume: Volume | null;
  patientPosition: string;
  /** Changes when the view gets another size, which moves the projection without moving the camera. */
  sizeRevision: number;
}

/** Long enough to leave the patient on every side: half the diagonal of the images. */
function axisLength({ dimensions, spacing }: Volume): number {
  return Math.hypot(...dimensions.map((n, axis) => n * spacing[axis])) / 2;
}

/**
 * The central axes of the plan's beams over the 3D picture, from the side each beam enters to its
 * isocenter (SYS-028), and the field of the beam chosen (SRS-077). They are drawn on top, so anatomy in front does not hide them.
 */
export default function ThreeDBeams({ scene, volume, patientPosition, sizeRevision }: ThreeDBeamsProps) {
  const plan = useDoseStore((s) => s.plan);
  const showBeams = useDoseStore((s) => s.showBeams);
  const [drawn, setDrawn] = useState<DrawnBeam[]>([]);
  const [edges, setEdges] = useState<Array<[Point, Point]>>([]);
  const view = useBeamView();
  const axes = useMemo(
    () => (showBeams && plan?.status === 'loaded' ? beamAxes(plan.plan, patientPosition).axes : []),
    [plan, showBeams, patientPosition]
  );

  const field = useMemo<Field | null>(() => {
    // Only a beam the views draw: an arc whose couch moves, for one, has no axes and so no field.
    if (!view || !volume || !axes.some((axis) => axis.beamIndex === view.beamIndex)) return null;
    const point = view.steps[view.step]?.point;
    if (point === undefined) return null;
    const placed = beamFrame(view.beam, point, patientPosition);
    if (!placed.ok) return null;
    const { isocenter, x, y, towardSource, sad } = placed.frame;
    const reach = Math.min(axisLength(volume), sad * 0.9);
    const { box } = apertureAt(view.beam, point);
    const corners = box ? [[box.x[0], box.y[0]], [box.x[1], box.y[0]], [box.x[1], box.y[1]], [box.x[0], box.y[1]]] : [];
    const at = (along: number) => corners.map(([xb, yb]): Vec3 => {
      const [u, v] = rotateByCollimator(xb, yb, view.beam.controlPoints[point].collimator ?? 0);
      const k = 1 - along / sad;
      return isocenter.map((value, a) => value + towardSource[a] * along + (x[a] * u + y[a] * v) * k) as Vec3;
    });
    const near = at(reach);
    const far = at(0);
    const around = (ring: Vec3[]) => ring.map((corner, i): [Vec3, Vec3] => [corner, ring[(i + 1) % ring.length]]);
    return {
      label: view.beam.name || `Beam ${view.beam.number ?? view.beamIndex + 1}`,
      axis: [isocenter.map((value, a) => value + towardSource[a] * reach) as Vec3, isocenter],
      lines: [...around(near), ...around(far), ...near.map((corner, i): [Vec3, Vec3] => [corner, far[i]])],
    };
  }, [view, volume, axes, patientPosition]);

  useEffect(() => {
    if (!scene || !volume || axes.length === 0) {
      setDrawn([]);
      setEdges([]);
      return;
    }
    const reach = axisLength(volume);
    // The beam chosen is drawn as its field, the others by their axes.
    const lines = axes
      .filter((axis) => !field || axis.beamIndex !== view?.beamIndex)
      .map(({ key, label, isocenter, towardSource }) => ({ key, label, ends: [isocenter.map((value, a) => value + towardSource[a] * reach) as Vec3, isocenter] }));
    if (field) lines.push({ key: 'chosen', label: field.label, ends: field.axis });
    const update = () => {
      setDrawn(
        lines.flatMap(({ key, label, ends }) => {
          const segment = scene.projectSegment(ends[0], ends[1]);
          return segment ? [{ key, label, source: segment[0], isocenter: segment[1] }] : [];
        })
      );
      setEdges((field?.lines ?? []).flatMap(([from, to]) => { const s = scene.projectSegment(from, to); return s ? [s] : []; }));
    };
    update();
    return scene.onCameraChange(update);
  }, [scene, volume, axes, field, view?.beamIndex, sizeRevision]);

  if (drawn.length === 0) return null;
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full select-none" role="group" aria-label="Beams (3D)">
      {drawn.map(({ key, label, source, isocenter }) => (
        <g key={key} data-beam={label} data-chosen={key === 'chosen'} className={key === 'chosen' ? 'stroke-yellow-300' : 'stroke-yellow-300 opacity-50'}>
          <line x1={source[0]} y1={source[1]} x2={isocenter[0]} y2={isocenter[1]} strokeWidth={1.5} />
          <circle cx={isocenter[0]} cy={isocenter[1]} r={5} fill="none" strokeWidth={1.5} />
          <path d={`M${isocenter[0] - 8} ${isocenter[1]}h16M${isocenter[0]} ${isocenter[1] - 8}v16`} strokeWidth={1} />
          <text x={source[0]} y={source[1] - 4} textAnchor="middle" className="fill-yellow-200 stroke-none font-mono text-[11px]">{label}</text>
        </g>
      ))}
      {edges.length > 0 ? (
        <path data-testid="beam-field" className="fill-none stroke-yellow-300" strokeWidth={1.5} d={edges.map(([a, b]) => `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`).join('')} />
      ) : null}
    </svg>
  );
}
