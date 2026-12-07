import type { Vec3, ViewportCamera } from './orientationMarkers';

export interface GizmoMarker {
  letter: string;
  /** Screen position in the range -1 to 1: right is positive. */
  x: number;
  /** Screen position in the range -1 to 1: up is positive. */
  y: number;
  /** False when the direction points away from the viewer. */
  facing: boolean;
}

// Patient (LPS) axes: [letter for the positive end, letter for the negative end].
const AXES: Array<{ unit: Vec3; positive: string; negative: string }> = [
  { unit: [1, 0, 0], positive: 'L', negative: 'R' },
  { unit: [0, 1, 0], positive: 'P', negative: 'A' },
  { unit: [0, 0, 1], positive: 'S', negative: 'I' },
];

// An axis whose projection on the screen is shorter than this is seen end-on.
const END_ON_LENGTH = 0.15;

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalise(v: Vec3): Vec3 | null {
  const length = Math.hypot(...v);
  return length > 0 && Number.isFinite(length) ? [v[0] / length, v[1] / length, v[2] / length] : null;
}

/**
 * Where each patient direction points on the screen for a camera given in patient (LPS) coordinates.
 * The frame is built from the plane normal alone (right = viewUp x n, up = n x right), so a viewUp
 * that is not perpendicular to the normal after an elevation still gives the true screen axes.
 * An axis seen end-on keeps only its end that faces the viewer, at the centre. Returns no markers
 * when the camera is degenerate: a missing marker is better than a wrong one.
 */
export function gizmoMarkers(camera: ViewportCamera): GizmoMarker[] {
  const n = normalise(camera.viewPlaneNormal);
  const right = n && normalise(cross(camera.viewUp, n));
  if (!n || !right) return [];
  const up = cross(n, right);

  return AXES.flatMap(({ unit, positive, negative }): GizmoMarker[] => {
    const x = dot(unit, right);
    const y = dot(unit, up);
    const depth = dot(unit, n);

    if (Math.hypot(x, y) < END_ON_LENGTH) {
      return [{ letter: depth > 0 ? positive : negative, x: 0, y: 0, facing: true }];
    }
    return [
      { letter: positive, x, y, facing: depth >= 0 },
      { letter: negative, x: 0 - x, y: 0 - y, facing: -depth >= 0 },
    ];
  });
}
