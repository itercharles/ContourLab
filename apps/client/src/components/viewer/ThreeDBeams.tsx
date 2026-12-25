import { useEffect, useMemo, useState } from 'react';
import type { Volume } from '@contourlab/shared-types';
import { beamAxes, type Vec3 } from '../../core/dose/beamGeometry';
import type { ThreeDScene } from '../../core/rendering/threeDScene';
import { useDoseStore } from '../../core/store/doseStore';

type Point = [number, number];

interface DrawnBeam {
  key: string;
  label: string;
  source: Point;
  isocenter: Point;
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
 * isocenter (SYS-028). They are drawn on top, so anatomy in front does not hide them.
 */
export default function ThreeDBeams({ scene, volume, patientPosition, sizeRevision }: ThreeDBeamsProps) {
  const plan = useDoseStore((s) => s.plan);
  const showBeams = useDoseStore((s) => s.showBeams);
  const [drawn, setDrawn] = useState<DrawnBeam[]>([]);
  const axes = useMemo(
    () => (showBeams && plan?.status === 'loaded' ? beamAxes(plan.plan, patientPosition).axes : []),
    [plan, showBeams, patientPosition]
  );

  useEffect(() => {
    if (!scene || !volume || axes.length === 0) {
      setDrawn([]);
      return;
    }
    const reach = axisLength(volume);
    const update = () =>
      setDrawn(
        axes.flatMap(({ key, label, isocenter, towardSource }) => {
          const entry = isocenter.map((value, a) => value + towardSource[a] * reach) as Vec3;
          const segment = scene.projectSegment(entry, isocenter);
          return segment ? [{ key, label, source: segment[0], isocenter: segment[1] }] : [];
        })
      );
    update();
    return scene.onCameraChange(update);
  }, [scene, volume, axes, sizeRevision]);

  if (drawn.length === 0) return null;
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full select-none" role="group" aria-label="Beams (3D)">
      {drawn.map(({ key, label, source, isocenter }) => (
        <g key={key} data-beam={label} className="stroke-yellow-300">
          <line x1={source[0]} y1={source[1]} x2={isocenter[0]} y2={isocenter[1]} strokeWidth={1.5} />
          <circle cx={isocenter[0]} cy={isocenter[1]} r={5} fill="none" strokeWidth={1.5} />
          <path d={`M${isocenter[0] - 8} ${isocenter[1]}h16M${isocenter[0]} ${isocenter[1] - 8}v16`} strokeWidth={1} />
          <text x={source[0]} y={source[1] - 4} textAnchor="middle" className="fill-yellow-200 stroke-none font-mono text-[11px]">{label}</text>
        </g>
      ))}
    </svg>
  );
}
