import { describe, expect, it } from 'vitest';
import type { RtPlanSummary } from '@contourlab/shared-types';
import { beamAxes, clipLineToBox, projectAxis, sourceDirection, type BeamAxis, type Vec3 } from './beamGeometry';
import { parseRtplanMetadata } from './rtplanSummary';
import { makeTestPlanMetadata, type TestBeam, type TestPlanOptions } from './testRtplan';

const ISO: Vec3 = [10, -20, 30];

function plan(options: TestPlanOptions): RtPlanSummary {
  const result = parseRtplanMetadata(makeTestPlanMetadata(options), '1.2.3.for');
  if (!result.ok) throw new Error(result.reason);
  return result.plan;
}

function beam(overrides: Partial<TestBeam> = {}): TestBeam {
  return { number: 1, name: 'B1', gantry: [0], couch: 0, isocenter: ISO, setup: 1, deliveryType: 'TREATMENT', ...overrides };
}

const HFS_SETUP = [{ number: 1, position: 'HFS' }];

/** The patient side a direction points to: its dominant LPS axis and sign. */
function side(d: Vec3): string {
  const axis = [0, 1, 2].reduce((best, i) => (Math.abs(d[i]) > Math.abs(d[best]) ? i : best), 0);
  const positive = d[axis] > 0;
  return [positive ? 'L' : 'R', positive ? 'P' : 'A', positive ? 'S' : 'I'][axis];
}

/** The angle in degrees between a direction and the unit axis of a patient side. */
function offAxisDeg(d: Vec3, expected: string): number {
  const unit: Record<string, Vec3> = { L: [1, 0, 0], R: [-1, 0, 0], P: [0, 1, 0], A: [0, -1, 0], S: [0, 0, 1], I: [0, 0, -1] };
  const u = unit[expected];
  const cos = (d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / Math.hypot(...d);
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
}

describe('sourceDirection (IEC 61217 to DICOM LPS)', () => {
  // Expected entry sides typed from IEC 61217, not derived from the code under test.
  const ENTRY: Record<string, string[]> = {
    HFS: ['A', 'L', 'P', 'R'],
    HFP: ['P', 'R', 'A', 'L'],
    FFS: ['A', 'R', 'P', 'L'],
    FFP: ['P', 'L', 'A', 'R'],
  };
  for (const [position, sides] of Object.entries(ENTRY)) {
    it(`@links:SYS-028 @testing:T1 ${position}: gantry 0, 90, 180 and 270 enter from ${sides.join(', ')} and pass through the isocenter`, () => {
      [0, 90, 180, 270].forEach((gantry, index) => {
        const p = plan({ setups: [{ number: 1, position }], beams: [beam({ gantry: [gantry] })] });
        const { axes } = beamAxes(p, position);
        expect(axes).toHaveLength(1);
        const d = axes[0].towardSource;
        expect(side(d)).toBe(sides[index]);
        expect(offAxisDeg(d, sides[index])).toBeLessThan(0.5);
        expect(axes[0].isocenter).toEqual(ISO);
      });
    });
  }

  it('@links:SYS-028 @testing:T2 a head-first supine beam at gantry 90 enters inferiorly at couch 90 and superiorly at couch 270', () => {
    const at90 = sourceDirection(90, 90, 'HFS') as Vec3;
    const at270 = sourceDirection(90, 270, 'HFS') as Vec3;
    expect(side(at90)).toBe('I');
    expect(offAxisDeg(at90, 'I')).toBeLessThan(0.5);
    expect(side(at270)).toBe('S');
    expect(offAxisDeg(at270, 'S')).toBeLessThan(0.5);
    // Gantry 0 points up whatever the couch angle.
    expect(side(sourceDirection(0, 45, 'HFS') as Vec3)).toBe('A');
  });

  it('refuses positions the chain does not cover', () => {
    for (const position of ['HFDL', 'HFDR', 'FFDL', 'FFDR', '']) expect(sourceDirection(0, 0, position)).toBeNull();
  });
});

describe('beamAxes', () => {
  const reasonFor = (options: TestPlanOptions, image = 'HFS') => {
    const { axes, notDrawn } = beamAxes(plan(options), image);
    expect(axes).toHaveLength(0);
    return notDrawn[0]?.reason ?? '';
  };

  it('@links:SYS-028 @testing:T3 does not draw a beam it cannot place, and says why', () => {
    expect(reasonFor({ setups: HFS_SETUP, beams: [beam({ isocenter: undefined })] })).toBe('No isocenter in the plan.');
    expect(reasonFor({ setups: HFS_SETUP, beams: [beam({ gantry: [''] })] })).toBe('No gantry angle in the plan.');
    expect(reasonFor({ setups: HFS_SETUP, beams: [beam({ couch: undefined })] })).toBe('No couch angle in the plan.');
    expect(reasonFor({ beams: [beam()] })).toBe('The plan states no patient position for this beam.');
    expect(reasonFor({ setups: [{ number: 1, position: 'HFDL' }], beams: [beam()] }, 'HFDL')).toContain('HFDL is not supported');
    expect(reasonFor({ setups: HFS_SETUP, beams: [beam()] }, 'FFS')).toBe("The plan's patient position HFS differs from the image set's FFS.");
    expect(reasonFor({ setups: HFS_SETUP, beams: [beam()] }, '')).toBe('The image set states no patient position.');
    for (const tableTop of [{ eccentric: 5 }, { pitch: 1.5 }, { roll: -2 }, { roll: 1, atPoint: 1 }]) {
      expect(reasonFor({ setups: HFS_SETUP, beams: [beam({ gantry: [181, 179], rotation: 'CW', tableTop })] })).toContain('table top is rotated');
    }
    expect(reasonFor({ setups: HFS_SETUP, beams: [beam({ gantry: [181, 90, 179], rotation: 'CW', couchPerPoint: [0, 10] })] })).toContain('couch moves');
  });

  it('draws a beam whose table-top angles are present but zero, and uses the only setup when the beam names none', () => {
    const { axes } = beamAxes(plan({ setups: HFS_SETUP, beams: [beam({ setup: undefined, tableTop: { eccentric: 0, pitch: 0, roll: 0 } })] }), 'hfs');
    expect(axes).toHaveLength(1);
    const twoSetups = plan({ setups: [{ number: 1, position: 'HFS' }, { number: 2, position: 'FFS' }], beams: [beam({ setup: undefined })] });
    expect(beamAxes(twoSetups, 'HFS').notDrawn[0].reason).toBe('The plan states no patient position for this beam.');
  });

  it('@links:SYS-028 @testing:T4 draws an arc as its start and stop axes, each labelled', () => {
    const { axes } = beamAxes(plan({ setups: HFS_SETUP, beams: [beam({ name: 'Arc1', gantry: [181, 270, 0, 90, 179], rotation: 'CW' })] }), 'HFS');
    expect(axes.map((a) => a.label)).toEqual(['Arc1 start', 'Arc1 stop']);
    expect(offAxisDeg(axes[0].towardSource, 'P')).toBeCloseTo(1, 5);
    expect(offAxisDeg(axes[1].towardSource, 'P')).toBeCloseTo(1, 5);
    expect(axes[0].towardSource[0]).toBeLessThan(0); // 181 is just past posterior, on the patient's right
    expect(axes[1].towardSource[0]).toBeGreaterThan(0);
  });

  it('@links:SRS-066 @testing:T2 does not draw a setup beam, nor list it as refused', () => {
    const { axes, notDrawn } = beamAxes(plan({ setups: HFS_SETUP, beams: [beam({ name: 'Setup AP', deliveryType: 'SETUP' }), beam({ number: 2, name: 'G0' })] }), 'HFS');
    expect(axes.map((a) => a.label)).toEqual(['G0']);
    expect(notDrawn).toEqual([]);
  });
});

describe('projectAxis', () => {
  const axis = (towardSource: Vec3): BeamAxis => ({ key: 'k', beamName: 'B', beamIndex: 0, label: 'B', isocenter: [0, 0, 0], towardSource });
  const axial = (z: number) => ({ focalPoint: [5, 5, z] as Vec3, viewPlaneNormal: [0, 0, 1] as Vec3 });

  it('@links:SRS-066 @testing:T1 is solid in the plane, dashed off the isocenter slice and for a non-coplanar beam, and a point when perpendicular', () => {
    const inPlane = projectAxis(axis([1, 0, 0]), axial(0.4), 1);
    expect(inPlane).toMatchObject({ kind: 'line', inPlane: true });
    if (inPlane.kind === 'line') {
      expect(inPlane.isocenter).toEqual([0, 0, 0.4]);
      expect(inPlane.direction).toEqual([1, 0, 0]);
    }
    expect(projectAxis(axis([1, 0, 0]), axial(5), 1)).toMatchObject({ kind: 'line', inPlane: false });
    // Couch 45: the axis leaves the axial plane at 45 degrees, so it is dashed even on its isocenter slice.
    const oblique = projectAxis(axis([Math.SQRT1_2, 0, Math.SQRT1_2]), axial(0), 1);
    expect(oblique).toMatchObject({ kind: 'line', inPlane: false });
    // Perpendicular to the view: a point where the axis crosses the plane.
    const point = projectAxis(axis([0, 0, 1]), axial(7), 1);
    expect(point.kind).toBe('point');
    if (point.kind === 'point') {
      expect(point.at).toEqual([0, 0, 7]);
      expect(point.inPlane).toBe(false);
    }
  });
});

describe('clipLineToBox', () => {
  it('returns the box-edge points, the second on the side of q', () => {
    expect(clipLineToBox([50, 50], [60, 50], 100, 80)).toEqual([[0, 50], [100, 50]]);
    expect(clipLineToBox([50, 50], [40, 50], 100, 80)).toEqual([[100, 50], [0, 50]]);
    expect(clipLineToBox([50, 200], [60, 200], 100, 80)).toBeNull();
    expect(clipLineToBox([5, 5], [5, 5], 100, 80)).toBeNull();
  });
});
