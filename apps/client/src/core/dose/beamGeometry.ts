import type { RtPlanBeam, RtPlanSummary } from '@contourlab/shared-types';

export type Vec3 = [number, number, number];

const DEG = Math.PI / 180;
const SUPPORTED = ['HFS', 'HFP', 'FFS', 'FFP'] as const;
type SupportedPosition = (typeof SUPPORTED)[number];

/** Perpendicular when the projected direction is shorter than this; solid only within this angle of the plane. */
const PERPENDICULAR_EPSILON = 1e-3;
const IN_PLANE_SIN = Math.sin(0.5 * DEG);

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const length = (a: Vec3) => Math.sqrt(dot(a, a));
const normalise = (a: Vec3): Vec3 => scale(a, 1 / length(a));

function isSupported(position: string): position is SupportedPosition {
  return (SUPPORTED as readonly string[]).includes(position);
}

/** A direction of the IEC 61217 fixed system in DICOM patient coordinates; null for a position the chain does not cover. */
export function fixedToPatient(fixed: Vec3, couchDeg: number, position: string): Vec3 | null {
  if (!isSupported(position)) return null;
  const c = couchDeg * DEG;
  // Patient support system: s = Rz(-c) f.
  const xs = Math.cos(c) * fixed[0] + Math.sin(c) * fixed[1];
  const ys = -Math.sin(c) * fixed[0] + Math.cos(c) * fixed[1];
  const zs = fixed[2];
  switch (position) {
    case 'HFS': return [xs, -zs, ys];
    case 'HFP': return [-xs, zs, ys];
    case 'FFS': return [-xs, -zs, -ys];
    case 'FFP': return [xs, zs, -ys];
  }
}

/**
 * Unit vector from the isocenter toward the source, in DICOM patient coordinates (LPS), through the
 * IEC 61217 chain (SWDD-026): gantry in the fixed system, couch rotation into the patient support
 * system, patient position into the patient. Null for a position the chain does not cover.
 */
export function sourceDirection(gantryDeg: number, couchDeg: number, position: string): Vec3 | null {
  const g = gantryDeg * DEG;
  // Fixed system: X right of an observer facing the gantry from the couch foot, Y toward the gantry, Z up.
  return fixedToPatient([Math.sin(g), 0, Math.cos(g)], couchDeg, position);
}

export interface BeamAxis {
  key: string;
  beamName: string;
  /** Index of the beam in the plan. */
  beamIndex: number;
  label: string;
  isocenter: Vec3;
  towardSource: Vec3;
}

export interface BeamNotDrawn {
  beamName: string;
  reason: string;
}

/** Why a beam cannot be placed in the patient, or null when it can. */
export function beamRefusal(beam: RtPlanBeam, imagePatientPosition: string): string | null {
  if (!beam.isocenter) return 'No isocenter in the plan.';
  if (beam.gantryStart === null) return 'No gantry angle in the plan.';
  if (beam.couch === null) return 'No couch angle in the plan.';
  if (beam.tableTopRotated) return 'The table top is rotated (eccentric, pitch or roll); such beams are not drawn.';
  if (beam.couchMoves) return 'The couch moves during this arc; such arcs are not drawn.';
  if (!beam.patientPosition) return 'The plan states no patient position for this beam.';
  if (!isSupported(beam.patientPosition)) {
    return `Patient position ${beam.patientPosition} is not supported; only HFS, HFP, FFS and FFP beams are drawn.`;
  }
  if (!imagePatientPosition) return 'The image set states no patient position.';
  if (beam.patientPosition !== imagePatientPosition) {
    return `The plan's patient position ${beam.patientPosition} differs from the image set's ${imagePatientPosition}.`;
  }
  return null;
}

/** The central axes of the plan's treatment beams, and why each other treatment beam is not drawn (SYS-028). */
export function beamAxes(plan: RtPlanSummary, imagePatientPosition: string): { axes: BeamAxis[]; notDrawn: BeamNotDrawn[] } {
  const image = imagePatientPosition.trim().toUpperCase();
  const axes: BeamAxis[] = [];
  const notDrawn: BeamNotDrawn[] = [];
  plan.beams.forEach((beam, index) => {
    if (beam.deliveryType !== '' && beam.deliveryType !== 'TREATMENT') return;
    const reason = beamRefusal(beam, image);
    if (reason) {
      notDrawn.push({ beamName: beam.name, reason });
      return;
    }
    // Checked by beamRefusal(); the guards satisfy the type checker.
    if (!beam.isocenter || beam.gantryStart === null || beam.couch === null) return;
    const name = beam.name || `Beam ${beam.number ?? index + 1}`;
    const axis = (gantry: number, suffix: string, label: string) => {
      const towardSource = sourceDirection(gantry, beam.couch as number, beam.patientPosition);
      if (towardSource) axes.push({ key: `${index}-${suffix}`, beamName: beam.name, beamIndex: index, label, isocenter: beam.isocenter as Vec3, towardSource });
    };
    if (beam.rotation) {
      axis(beam.gantryStart, 'start', `${name} start`);
      if (beam.gantryStop !== null) axis(beam.gantryStop, 'stop', `${name} stop`);
    } else {
      axis(beam.gantryStart, 'axis', name);
    }
  });
  return { axes, notDrawn };
}

export interface ViewCamera {
  focalPoint: Vec3;
  viewPlaneNormal: Vec3;
}

export type ProjectedAxis =
  | { kind: 'line'; through: Vec3; direction: Vec3; isocenter: Vec3; inPlane: boolean }
  | { kind: 'point'; at: Vec3; inPlane: boolean };

/**
 * The axis as a view shows it (SRS-066): its orthogonal projection onto the view plane, solid only
 * when the axis lies in the plane; a point where it crosses the plane when it is perpendicular to it.
 */
export function projectAxis(axis: BeamAxis, camera: ViewCamera, halfSliceMm: number): ProjectedAxis {
  const n = normalise(camera.viewPlaneNormal);
  const d = normalise(axis.towardSource);
  const offset = dot([axis.isocenter[0] - camera.focalPoint[0], axis.isocenter[1] - camera.focalPoint[1], axis.isocenter[2] - camera.focalPoint[2]], n);
  const dn = dot(d, n);
  const inPlane = Math.abs(offset) <= halfSliceMm && Math.abs(dn) <= IN_PLANE_SIN;
  const projectedDirection = add(d, scale(n, -dn));
  if (length(projectedDirection) < PERPENDICULAR_EPSILON) {
    return { kind: 'point', at: add(axis.isocenter, scale(d, -offset / dn)), inPlane: Math.abs(offset) <= halfSliceMm };
  }
  const isocenter = add(axis.isocenter, scale(n, -offset));
  return { kind: 'line', through: isocenter, direction: normalise(projectedDirection), isocenter, inPlane };
}

export type Point2 = [number, number];

/**
 * The two points where the infinite canvas line through p and q leaves the box [0, width] x [0, height],
 * the first on the side away from q and the second on q's side; null when the line misses the box.
 */
export function clipLineToBox(p: Point2, q: Point2, width: number, height: number): [Point2, Point2] | null {
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return null;
  let tMin = -Infinity;
  let tMax = Infinity;
  const clip = (delta: number, start: number, max: number) => {
    if (Math.abs(delta) < 1e-12) return start >= 0 && start <= max;
    const a = (0 - start) / delta;
    const b = (max - start) / delta;
    tMin = Math.max(tMin, Math.min(a, b));
    tMax = Math.min(tMax, Math.max(a, b));
    return true;
  };
  if (!clip(dx, p[0], width) || !clip(dy, p[1], height) || tMin > tMax) return null;
  return [
    [p[0] + tMin * dx, p[1] + tMin * dy],
    [p[0] + tMax * dx, p[1] + tMax * dy],
  ];
}
