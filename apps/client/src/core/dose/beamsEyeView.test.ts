import { describe, expect, it } from 'vitest';
import { apertureAt, beamFrame, beamSteps, fieldHalfSize, frameLetters, leavesInField, projectPoint, rotateByCollimator } from './beamsEyeView';
import { testBeam, testPoint, withLeaves } from './testBeam';

const A = [-30, -30, -30, -30, 0, 0, 0, 0];
const B = [0, 0, 0, 0, 20, 20, 20, 20];

function frameAt(gantry: number, more: Parameters<typeof testBeam>[0] = {}, couch = 0, image = more.patientPosition ?? 'HFS') {
  const placed = beamFrame(testBeam({ controlPoints: [testPoint({ gantry, couch, isocenter: [10, 20, 30] })], ...more }), 0, image);
  if (!placed.ok) throw new Error(placed.reason);
  return placed.frame;
}

describe('beamSteps @links:SRS-077', () => {
  it('@testing:T1 gives a step-and-shoot field one step for each segment, without the travel between them', () => {
    const beam = withLeaves(testBeam(), [A, A, B, B], [0, 0.4, 0.4, 1]);
    expect(beamSteps(beam, 200)).toEqual({ kind: 'segment', steps: [{ point: 0, mu: 80, totalMU: 80 }, { point: 2, mu: 120, totalMU: 200 }] });
  });

  it('@testing:T1 gives an open field one segment, and scales by the final weight the plan states', () => {
    const beam = testBeam({ controlPoints: [testPoint(), testPoint({ metersetWeight: 100 })], finalMetersetWeight: 100 });
    expect(beamSteps(beam, 50)).toEqual({ kind: 'segment', steps: [{ point: 0, mu: 50, totalMU: 50 }] });
  });

  it('@testing:T2 gives an arc and a sliding window every control point', () => {
    const arc = testBeam({ rotation: 'CW', controlPoints: [181, 0, 179].map((gantry, i) => testPoint({ gantry, metersetWeight: i / 2 })) });
    expect(beamSteps(arc, 100)).toEqual({ kind: 'control point', steps: [{ point: 0, mu: 50, totalMU: 50 }, { point: 1, mu: 50, totalMU: 100 }, { point: 2, mu: 0, totalMU: 100 }] });
    expect(beamSteps(withLeaves(testBeam(), [A, B], [0, 1]), 100)).toMatchObject({ kind: 'control point', steps: [{ point: 0 }, { point: 1 }] });
  });

  it('@testing:T3 gives no MU where the plan has none, and every control point where a weight is missing', () => {
    expect(beamSteps(testBeam(), null).steps).toEqual([{ point: 0, mu: null, totalMU: null }]);
    const unweighted = testBeam({ controlPoints: [testPoint(), testPoint({ metersetWeight: null })] });
    expect(beamSteps(unweighted, 100)).toEqual({ kind: 'control point', steps: [{ point: 0, mu: null, totalMU: null }, { point: 1, mu: null, totalMU: null }] });
  });
});

describe('apertureAt @links:SRS-076', () => {
  const length = (lines: number[][] | null) => (lines ?? []).reduce((sum, [x1, y1, x2, y2]) => sum + Math.hypot(x2 - x1, y2 - y1), 0);

  it('@testing:T1 is the jaw rectangle without leaves', () => {
    const { outline, box } = apertureAt(testBeam({ controlPoints: [testPoint({ positions: { ASYMX: [-20, 30], ASYMY: [-10, 40] } })] }), 0);
    expect(box).toEqual({ x: [-20, 30], y: [-10, 40] });
    expect(length(outline)).toBe(200);
  });

  it('@testing:T1 is what both the leaves and the jaws leave open, with a step where leaves differ', () => {
    const beam = withLeaves(testBeam(), [[-30, -30, -10, -60, 10, 10, 10, 60]], [0]);
    beam.controlPoints[0].positions.ASYMY = [-40, 50];
    const { outline, box } = apertureAt(beam, 0);
    // Pairs from the bottom: 40 x 15 (cut by the jaw), 40 x 25, 20 x 25, and 100 x 25 (cut by the X jaws).
    expect(box).toEqual({ x: [-50, 50], y: [-40, 50] });
    // Sides 2 x 90, below 40, above 100, and the steps 20 and 40 + 40.
    expect(length(outline)).toBe(180 + 140 + 100);
  });

  it('@testing:T1 leaves closed pairs out and tells open areas apart', () => {
    const { outline, box } = apertureAt(withLeaves(testBeam(), [[-10, 0, 0, 20, 10, 0, 0, 30]], [0]), 0);
    expect(length(outline)).toBe(2 * (20 + 25) + 2 * (10 + 25));
    expect(box).toEqual({ x: [-10, 30], y: [-50, 50] });
    expect(apertureAt(withLeaves(testBeam(), [[0, 0, 0, 0, 0, 0, 0, 0]], [0]), 0)).toMatchObject({ outline: [], box: null, problems: [] });
  });

  it('@testing:T1 turns with leaves that travel along Y', () => {
    const beam = withLeaves(testBeam(), [[-30, -30, -10, -10, 10, 10, 10, 10]], [0]);
    const turned = { ...beam, limitingDevices: beam.limitingDevices.map((d) => ({ ...d, type: d.type.replace('MLCX', 'MLCY') })), controlPoints: [testPoint({ positions: { ASYMX: [-50, 50], ASYMY: [-50, 50], MLCY: beam.controlPoints[0].positions.MLCX } })] };
    expect(apertureAt(turned, 0).box).toEqual({ x: [-50, 50], y: [-30, 10] });
    expect(length(apertureAt(turned, 0).outline)).toBe(length(apertureAt(beam, 0).outline));
  });

  it('@testing:T2 draws no open area when positions are missing or do not fit the leaves, and says so', () => {
    const missing = withLeaves(testBeam(), [A], [0]);
    delete missing.controlPoints[0].positions.MLCX;
    expect(apertureAt(missing, 0)).toMatchObject({ outline: null, box: null, problems: [expect.stringContaining('MLCX')] });
    expect(apertureAt(withLeaves(testBeam(), [[1, 2, 3]], [0]), 0).outline).toBeNull();
    expect(apertureAt(testBeam({ limitingDevices: [], controlPoints: [testPoint({ positions: {} })] }), 0)).toMatchObject({ outline: null, problems: [expect.stringContaining('no jaws or leaves')] });
  });

  it('@testing:T1 draws the leaves between the jaws only, and keeps one scale for all steps', () => {
    const beam = withLeaves(testBeam(), [A, B], [0, 1]);
    beam.controlPoints[0].positions.ASYMY = [-10, 10];
    const aperture = apertureAt(beam, 0);
    expect(leavesInField(aperture.leaves[0], aperture).map((s) => s.low)).toEqual([-25, 0]);
    expect(fieldHalfSize(beam)).toBeCloseTo(Math.hypot(20, 50) * 1.15);
  });
});

describe('the view from the source @links:SRS-076', () => {
  it.each([
    ['HFS', 0, 0, { right: 'L', top: 'S' }],
    ['HFS', 90, 0, { right: 'P', top: 'S' }],
    ['HFS', 180, 0, { right: 'R', top: 'S' }],
    ['HFS', 270, 0, { right: 'A', top: 'S' }],
    ['HFP', 0, 0, { right: 'R', top: 'S' }],
    ['FFS', 0, 0, { right: 'R', top: 'I' }],
    ['FFP', 0, 0, { right: 'L', top: 'I' }],
  ])('@testing:T3 has the patient the right way round: %s, gantry %d, couch %d', (patientPosition, gantry, couch, letters) => {
    expect(frameLetters(frameAt(gantry, { patientPosition }, couch))).toMatchObject(letters);
  });

  it('@testing:T3 puts a point where the rays through it meet the isocenter plane', () => {
    const frame = frameAt(0); // Source 1000 mm in front of the isocenter at (10, 20, 30).
    expect(projectPoint(frame, 10, 20, 30)).toEqual([0, 0]);
    const inPlane = projectPoint(frame, 35, 20, 0);
    expect(inPlane?.[0]).toBeCloseTo(25);
    expect(inPlane?.[1]).toBeCloseTo(-30);
    // 200 mm nearer the source it is magnified by 1000 / 800.
    expect(projectPoint(frame, 35, -180, 30)?.[0]).toBeCloseTo(31.25);
    expect(projectPoint(frame, 10, -980, 30)).toBeNull();
  });

  it('@testing:T3 turns the collimator counter-clockwise as seen from the source', () => {
    const [u, v] = rotateByCollimator(10, 0, 90);
    expect(u).toBeCloseTo(0);
    expect(v).toBeCloseTo(10);
  });

  it('@testing:T4 gives the reason when the patient cannot be placed', () => {
    const reason = (more: Parameters<typeof testBeam>[0], image = 'HFS') => { const r = beamFrame(testBeam(more), 0, image); return r.ok ? null : r.reason; };
    expect(reason({})).toBeNull();
    expect(reason({ sourceAxisDistance: null })).toContain('source-axis distance');
    expect(reason({ patientPosition: 'HFDR' })).toContain('HFDR');
    expect(reason({}, 'FFS')).toContain('differs');
    expect(reason({ tableTopRotated: true })).toContain('table top');
    expect(reason({ controlPoints: [testPoint({ gantry: null })] })).toContain('control point');
  });
});
