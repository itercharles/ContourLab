import type { RtPlanBeam, RtPlanControlPoint, RtPlanSummary } from '@contourlab/shared-types';
import { directionLetters } from '../rendering/orientationMarkers';
import { beamRefusal, fixedToPatient, type Vec3 } from './beamGeometry';

/** One place the beam's eye view can stand at: a segment of a static field or a control point of a moving one. */
export interface BeamStep {
  /** Index into beam.controlPoints of the shape shown. */
  point: number;
  /** MU delivered from this step to the next, and in all when it ends; null when the plan does not tell. */
  mu: number | null;
  totalMU: number | null;
}

export interface BeamSteps {
  kind: 'segment' | 'control point';
  steps: BeamStep[];
}

const EPS = 1e-6;
const DEG = Math.PI / 180;

function samePosition(a: RtPlanControlPoint, b: RtPlanControlPoint): boolean {
  const types = Object.keys(a.positions);
  return (
    a.gantry === b.gantry && a.collimator === b.collimator && a.couch === b.couch &&
    types.length === Object.keys(b.positions).length &&
    types.every((type) => b.positions[type]?.every((value, i) => Math.abs(value - a.positions[type][i]) < EPS))
  );
}

/**
 * The steps of a beam. Where nothing moves while the beam is on, each interval that delivers dose is a
 * segment; the intervals between, in which the leaves travel, are left out. Where something moves with
 * the beam on (an arc, a sliding window), or the weights are missing, every control point is a step.
 */
export function beamSteps(beam: RtPlanBeam, beamMU: number | null): BeamSteps {
  const points = beam.controlPoints;
  const weights = points.map((p) => p.metersetWeight);
  const final = beam.finalMetersetWeight ?? weights[weights.length - 1] ?? null;
  const isWeighted = weights.every((w) => w !== null) && final !== null && final > 0;
  const mu = (weight: number) => (beamMU === null || final === null ? null : (beamMU * weight) / final);
  if (!isWeighted) {
    return { kind: 'control point', steps: points.map((_, point) => ({ point, mu: null, totalMU: null })) };
  }
  const w = weights as number[];
  const isOn = (i: number) => w[i + 1] - w[i] > EPS;
  const moves = points.some((p, i) => i + 1 < points.length && isOn(i) && !samePosition(p, points[i + 1]));
  const all = points.map((_, point) => {
    const next = w[Math.min(point + 1, w.length - 1)];
    return { point, mu: mu(next - w[point]), totalMU: mu(next) };
  });
  if (moves) return { kind: 'control point', steps: all };
  const on = all.filter(({ point }) => point + 1 < points.length && isOn(point));
  return on.length > 0 ? { kind: 'segment', steps: on } : { kind: 'control point', steps: all };
}

/** An opening across one leaf pair: from low to high along the pair, open from a to b between its leaves. */
export interface Strip {
  low: number;
  high: number;
  a: number;
  b: number;
}

export interface Leaves {
  /** The axis the leaves travel along, in the beam limiting device system. */
  axis: 'x' | 'y';
  strips: Strip[];
}

export interface Aperture {
  jawsX: [number, number] | null;
  jawsY: [number, number] | null;
  leaves: Leaves[];
  /** The open area, as lines [x1, y1, x2, y2] in mm at the isocenter; null when it cannot be told. */
  outline: Array<[number, number, number, number]> | null;
  /** The smallest rectangle around the open area; null when nothing is open or it cannot be told. */
  box: { x: [number, number]; y: [number, number] } | null;
  problems: string[];
}

const clampTo = (low: number, high: number, [from, to]: [number, number]): [number, number] => [Math.max(low, from), Math.min(high, to)];

/** Lines around strips lying side by side: their ends, and where neighbours do not cover each other. */
function outlineOf(strips: Strip[]): Array<[number, number, number, number]> {
  const lines: Array<[number, number, number, number]> = [];
  const open = strips.filter((s) => s.b - s.a > EPS && s.high - s.low > EPS);
  for (const s of open) lines.push([s.a, s.low, s.a, s.high], [s.b, s.low, s.b, s.high]);
  const across = (at: number, a: number, b: number) => { if (b - a > EPS) lines.push([a, at, b, at]); };
  for (const at of new Set(open.flatMap((s) => [s.low, s.high]))) {
    const below = open.find((s) => s.high === at);
    const above = open.find((s) => s.low === at);
    if (below && above && Math.max(below.a, above.a) < Math.min(below.b, above.b)) {
      across(at, Math.min(below.a, above.a), Math.max(below.a, above.a));
      across(at, Math.min(below.b, above.b), Math.max(below.b, above.b));
    } else {
      if (below) across(at, below.a, below.b);
      if (above) across(at, above.a, above.b);
    }
  }
  return lines;
}

/** The strips two layers of leaves leave open together. */
function throughBoth(first: Strip[], second: Strip[]): Strip[] {
  return first.flatMap((s) =>
    second.flatMap((t) => {
      const low = Math.max(s.low, t.low);
      const high = Math.min(s.high, t.high);
      return high - low > EPS ? [{ low, high, a: Math.max(s.a, t.a), b: Math.min(s.b, t.b) }] : [];
    })
  );
}

/** Jaws, leaves and the open area of a beam at a control point, in the beam limiting device system. */
export function apertureAt(beam: RtPlanBeam, pointIndex: number): Aperture {
  const positions = beam.controlPoints[pointIndex]?.positions ?? {};
  const problems: string[] = [];
  let jawsX: [number, number] | null = null;
  let jawsY: [number, number] | null = null;
  const leaves: Leaves[] = [];
  for (const { type, pairs, boundaries } of beam.limitingDevices) {
    const values = positions[type];
    const isJaw = ['X', 'Y', 'ASYMX', 'ASYMY'].includes(type);
    const axis = /X\d*$/.test(type) ? 'x' : /Y\d*$/.test(type) ? 'y' : null;
    if (!values || axis === null || values.length !== 2 * (isJaw ? 1 : pairs) || (!isJaw && boundaries.length !== pairs + 1)) {
      problems.push(`The positions of ${type || 'a device'} are missing or incomplete.`);
      continue;
    }
    if (isJaw) {
      if (axis === 'x') jawsX = [values[0], values[1]];
      else jawsY = [values[0], values[1]];
      continue;
    }
    const strips = boundaries.slice(0, -1).map((edge, i) => ({ low: Math.min(edge, boundaries[i + 1]), high: Math.max(edge, boundaries[i + 1]), a: values[i], b: values[pairs + i] }));
    leaves.push({ axis, strips: strips.sort((s, t) => s.low - t.low) });
  }
  const base = { jawsX, jawsY, leaves, problems };
  const none = { ...base, outline: null, box: null };
  if (problems.length > 0) return none;
  const axes = new Set(leaves.map((l) => l.axis));
  if (axes.size > 1) return { ...none, problems: ['Leaves in two directions: the open area is not drawn.'] };
  const isY = axes.has('y');
  const wide: [number, number] = [-Infinity, Infinity];
  const along = (isY ? jawsY : jawsX) ?? wide;
  const across = (isY ? jawsX : jawsY) ?? wide;
  const whole: Strip[] = [{ low: across[0], high: across[1], a: along[0], b: along[1] }];
  const strips = leaves.reduce((open, layer) => throughBoth(open, layer.strips), whole).filter((s) => s.b - s.a > EPS);
  const edges = strips.flatMap((s) => [s.low, s.high, s.a, s.b]);
  if (edges.some((v) => !Number.isFinite(v))) return { ...none, problems: ['The plan gives no jaws or leaves for this beam.'] };
  const outline = outlineOf(strips);
  if (strips.length === 0) return { ...base, outline, box: null };
  const length: [number, number] = [Math.min(...strips.map((s) => s.a)), Math.max(...strips.map((s) => s.b))];
  const width: [number, number] = [Math.min(...strips.map((s) => s.low)), Math.max(...strips.map((s) => s.high))];
  return isY
    ? { ...base, outline: outline.map(([x1, y1, x2, y2]) => [y1, x1, y2, x2]), box: { x: width, y: length } }
    : { ...base, outline, box: { x: length, y: width } };
}

/** The leaves worth drawing: those at least partly between the jaws across them. */
export function leavesInField({ axis, strips }: Leaves, aperture: Aperture): Strip[] {
  const jaws = axis === 'x' ? aperture.jawsY : aperture.jawsX;
  return jaws ? strips.filter((s) => { const [low, high] = clampTo(s.low, s.high, jaws); return high - low > EPS; }) : strips;
}

/** Half the height of the picture in mm, the same for all steps of a beam so that stepping does not zoom. */
export function fieldHalfSize(beam: RtPlanBeam): number {
  let reach = 0;
  beam.controlPoints.forEach((_, i) => {
    const { box } = apertureAt(beam, i);
    if (box) reach = Math.max(reach, Math.hypot(Math.max(Math.abs(box.x[0]), Math.abs(box.x[1])), Math.max(Math.abs(box.y[0]), Math.abs(box.y[1]))));
  });
  return reach === 0 ? 120 : Math.min(250, Math.max(50, reach * 1.15));
}

/** The gantry system at a control point in patient coordinates: seen from the source, x is right and y up. */
export interface BeamFrame {
  isocenter: Vec3;
  x: Vec3;
  y: Vec3;
  towardSource: Vec3;
  sad: number;
}

/** Where the patient is seen from at a control point, or why the anatomy cannot be shown (SRS-076). */
export function beamFrame(beam: RtPlanBeam, pointIndex: number, imagePatientPosition: string): { ok: true; frame: BeamFrame } | { ok: false; reason: string } {
  const point = beam.controlPoints[pointIndex];
  const reason = beamRefusal({ ...beam, couchMoves: false }, imagePatientPosition.trim().toUpperCase());
  if (reason) return { ok: false, reason };
  if (!point || point.gantry === null || point.couch === null || !point.isocenter) return { ok: false, reason: 'The plan gives no gantry, couch or isocenter for this control point.' };
  if (beam.sourceAxisDistance === null || beam.sourceAxisDistance <= 0) return { ok: false, reason: 'The plan gives no source-axis distance.' };
  const g = point.gantry * DEG;
  const toPatient = (v: Vec3) => fixedToPatient(v, point.couch as number, beam.patientPosition);
  const x = toPatient([Math.cos(g), 0, -Math.sin(g)]);
  const y = toPatient([0, 1, 0]);
  const towardSource = toPatient([Math.sin(g), 0, Math.cos(g)]);
  if (!x || !y || !towardSource) return { ok: false, reason: 'The patient position is not supported.' };
  return { ok: true, frame: { isocenter: point.isocenter, x, y, towardSource, sad: beam.sourceAxisDistance } };
}

/** A patient point as the source sees it, in mm at the isocenter; null at or behind the source. */
export function projectPoint({ isocenter, x, y, towardSource, sad }: BeamFrame, px: number, py: number, pz: number): [number, number] | null {
  const dx = px - isocenter[0];
  const dy = py - isocenter[1];
  const dz = pz - isocenter[2];
  const depth = sad - (dx * towardSource[0] + dy * towardSource[1] + dz * towardSource[2]);
  if (depth < 1) return null;
  const k = sad / depth;
  return [(dx * x[0] + dy * x[1] + dz * x[2]) * k, (dx * y[0] + dy * y[1] + dz * y[2]) * k];
}

/** A point of the beam limiting device system in the gantry system: the collimator turns counter-clockwise seen from the source. */
export function rotateByCollimator(xb: number, yb: number, collimatorDeg: number): [number, number] {
  const c = Math.cos(collimatorDeg * DEG);
  const s = Math.sin(collimatorDeg * DEG);
  return [c * xb - s * yb, s * xb + c * yb];
}

const negative = (v: Vec3): Vec3 => [-v[0], -v[1], -v[2]];

export function frameLetters({ x, y }: BeamFrame): { left: string; right: string; top: string; bottom: string } {
  return { right: directionLetters(x), left: directionLetters(negative(x)), top: directionLetters(y), bottom: directionLetters(negative(y)) };
}

/** MU per fraction of a beam, from the fraction group that delivers it. */
export function beamMeterset(plan: RtPlanSummary, beam: RtPlanBeam): number | null {
  if (beam.number === null) return null;
  for (const group of plan.fractionGroups) {
    const reference = group.beams.find((ref) => ref.beamNumber === beam.number);
    if (reference) return reference.metersetMU;
  }
  return null;
}
