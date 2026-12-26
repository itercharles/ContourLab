import { useEffect, useState } from 'react';
import { gizmoMarkers, type GizmoMarker } from '../../core/rendering/orientationGizmo';
import { VIEW_DIRECTIONS, type ViewDirection } from '../../core/rendering/viewDirections';
import type { ThreeDScene } from '../../core/rendering/threeDScene';

// Half the width of the drawing, in SVG units; a marker at the edge of the range sits RADIUS from the centre.
const RADIUS = 26;

function same(a: GizmoMarker[], b: GizmoMarker[]): boolean {
  return (
    a.length === b.length &&
    a.every((m, i) => m.letter === b[i].letter && m.x === b[i].x && m.y === b[i].y && m.facing === b[i].facing)
  );
}

interface ThreeDOrientationMarkersProps {
  scene: Pick<ThreeDScene, 'getCamera' | 'onCameraChange'> | null;
  /** Clicking a letter looks at the patient from that side. */
  onView?: (direction: ViewDirection) => void;
}

// R/L/A/P/S/I markers of the 3D view, placed where each patient direction points on the screen and
// redrawn as the camera moves. If the camera cannot be read nothing is drawn: a missing marker is
// better than a wrong one, because the point of the markers is to tell left from right.
export default function ThreeDOrientationMarkers({ scene, onView }: ThreeDOrientationMarkersProps) {
  const [markers, setMarkers] = useState<GizmoMarker[]>([]);

  useEffect(() => {
    if (!scene) {
      setMarkers([]);
      return;
    }
    const update = () => {
      const camera = scene.getCamera();
      const next = camera ? gizmoMarkers(camera) : [];
      setMarkers((previous) => (same(previous, next) ? previous : next));
    };

    update();
    return scene.onCameraChange(update);
  }, [scene]);

  if (markers.length === 0) return null;

  return (
    <div
      className="pointer-events-none absolute bottom-6 left-2 z-10 h-[72px] w-[72px] select-none rounded bg-black/50"
      role="group"
      aria-label="Patient orientation (3D)"
    >
      <svg viewBox="-36 -36 72 72" className="h-full w-full">
        {markers.map((marker) => (
          <line
            key={`line-${marker.letter}`}
            x1={0}
            y1={0}
            x2={marker.x * RADIUS}
            y2={-marker.y * RADIUS}
            className="stroke-gray-600"
            strokeWidth={1}
          />
        ))}
        {markers.map((marker) => (
          <text
            key={marker.letter}
            data-orientation={marker.letter}
            data-facing={marker.facing}
            x={marker.x * RADIUS}
            y={-marker.y * RADIUS}
            textAnchor="middle"
            dominantBaseline="central"
            className={`pointer-events-auto cursor-pointer fill-amber-200 font-mono text-[12px] font-semibold hover:fill-white hover:opacity-100 ${marker.facing ? '' : 'opacity-40'}`}
            onClick={() => onView?.(marker.letter as ViewDirection)}
          >
            {marker.letter}
            <title>{`View from ${VIEW_DIRECTIONS.find(({ direction }) => direction === marker.letter)?.name}`}</title>
          </text>
        ))}
      </svg>
    </div>
  );
}
