import { describe, expect, it } from 'vitest';
import {
  deliveryBadge,
  energyLabel,
  gantryLabel,
  parseRtplanMetadata,
  referenceWithheldReason,
} from './rtplanSummary';
import { makeTestPlanMetadata, s, seq } from './testRtplan';

function parse(options: Parameters<typeof makeTestPlanMetadata>[0] = {}, doseFor = '1.2.3.for') {
  const result = parseRtplanMetadata(makeTestPlanMetadata(options), doseFor);
  if (!result.ok) throw new Error(result.reason);
  return result.plan;
}

describe('parseRtplanMetadata', () => {
  it('@links:SYS-027 @testing:T1 reads identity, status, prescription, fractions and every beam value as stored', () => {
    const plan = parse({
      structureSetUID: '1.2.3.rs',
      targets: [{ number: 1, description: 'PTV', doseGy: '60.0' }, { number: 2, description: 'Rectum', type: 'ORGAN_AT_RISK', doseGy: 50 }],
      groups: [{ number: 1, fractions: '20', beams: [{ number: 1, mu: '100' }, { number: 2, mu: 120.5 }, { number: 3, mu: 250 }] }],
      beams: [
        { number: 1, name: 'G0', energy: 6, gantry: [0], collimator: 0, couch: 0, deliveryType: 'TREATMENT' },
        { number: 2, name: 'E1', radiationType: 'ELECTRON', machine: 'Linac2', energy: '9', gantry: ['90'], collimator: 10.5, couch: 270, deliveryType: 'TREATMENT' },
        { number: 3, name: 'Arc1', energy: 6, gantry: [181, 90, 179], rotation: 'CW', collimator: 30, couch: 0, deliveryType: 'TREATMENT' },
      ],
    });
    expect(plan).toMatchObject({
      sopInstanceUID: '1.2.3.plan', label: 'PLAN1', name: 'Prostate 60/20', intent: 'CURATIVE', approvalStatus: 'APPROVED',
      frameOfReferenceUID: '1.2.3.for', referencedStructureSetSopInstanceUID: '1.2.3.rs',
    });
    // Only TARGET dose references are prescriptions.
    expect(plan.targets).toEqual([{ doseReferenceNumber: 1, description: 'PTV', prescriptionDoseGy: 60 }]);
    expect(plan.fractionGroups).toEqual([{ number: 1, fractionsPlanned: 20, beams: [{ beamNumber: 1, metersetMU: 100 }, { beamNumber: 2, metersetMU: 120.5 }, { beamNumber: 3, metersetMU: 250 }] }]);
    expect(plan.beams[0]).toMatchObject({ number: 1, name: 'G0', radiationType: 'PHOTON', deliveryType: 'TREATMENT', machine: 'TrueBeam1', energy: 6, gantryStart: 0, gantryStop: null, rotation: null, collimator: 0, couch: 0, isocenter: null, patientPosition: '', tableTopRotated: false, couchMoves: false });
    expect(plan.beams[1]).toMatchObject({ radiationType: 'ELECTRON', machine: 'Linac2', energy: 9, gantryStart: 90, collimator: 10.5, couch: 270 });
    expect(energyLabel(plan.beams[0])).toBe('6 MV');
    expect(energyLabel(plan.beams[1])).toBe('9 MeV');
  });

  it('@links:SRS-077 @testing:T6 reads the leaves of every control point and carries on what a later one leaves out', () => {
    const device = (type: string, ...values: number[]) => ({ '300A00B8': s('CS', type), '300A011C': s('DS', ...values) }) as never;
    const metadata = makeTestPlanMetadata({ beams: [{ number: 1, name: 'G0', gantry: [10, '', 20], collimator: 5, couch: 0, isocenter: [1, 2, 3] }] });
    const [item] = metadata['300A00B0'].Value as Array<Record<string, { vr: string; Value: unknown[] }>>;
    item['300A00B4'] = s('DS', 1000);
    item['300A010E'] = s('DS', 1);
    item['300A00F0'] = s('IS', 1);
    item['300A00B6'] = seq({ '300A00B8': s('CS', 'ASYMX'), '300A00BC': s('IS', 1) } as never, { '300A00B8': s('CS', 'MLCX'), '300A00BC': s('IS', 2), '300A00BE': s('DS', -10, 0, 10) } as never);
    const points = item['300A0111'].Value as Array<Record<string, unknown>>;
    points[0]['300A011A'] = seq(device('ASYMX', -50, 50), device('MLCX', -5, -6, 5, 6));
    points[2]['300A011A'] = seq(device('MLCX', -1, -2, 1, 2));
    [0, 0.5, 1].forEach((weight, i) => { points[i]['300A0134'] = s('DS', weight); });
    const result = parseRtplanMetadata(metadata, '1.2.3.for');
    if (!result.ok) throw new Error(result.reason);
    const [beam] = result.plan.beams;
    expect(beam).toMatchObject({ sourceAxisDistance: 1000, finalMetersetWeight: 1, accessories: ['block'] });
    expect(beam.limitingDevices).toEqual([{ type: 'ASYMX', pairs: 1, boundaries: [] }, { type: 'MLCX', pairs: 2, boundaries: [-10, 0, 10] }]);
    const later = { collimator: 5, couch: 0, isocenter: [1, 2, 3] };
    expect(beam.controlPoints).toEqual([
      { ...later, metersetWeight: 0, gantry: 10, positions: { ASYMX: [-50, 50], MLCX: [-5, -6, 5, 6] } },
      { ...later, metersetWeight: 0.5, gantry: 10, positions: { ASYMX: [-50, 50], MLCX: [-5, -6, 5, 6] } },
      { ...later, metersetWeight: 1, gantry: 20, positions: { ASYMX: [-50, 50], MLCX: [-1, -2, 1, 2] } },
    ]);
  });

  it('@links:SYS-027 @testing:T4 keeps a missing monitor unit, prescription, fraction count or angle as absent, never 0', () => {
    const plan = parse({
      targets: [{ number: 1, description: 'PTV' }],
      groups: [{ number: 1, beams: [{ number: 1 }] }],
      beams: [{ number: 1, name: 'G0', gantry: [''] }],
      approvalStatus: null,
    });
    expect(plan.targets[0].prescriptionDoseGy).toBeNull();
    expect(plan.fractionGroups[0].fractionsPlanned).toBeNull();
    expect(plan.fractionGroups[0].beams[0].metersetMU).toBeNull();
    expect(plan.beams[0]).toMatchObject({ energy: null, gantryStart: null, collimator: null, couch: null, deliveryType: '' });
    expect(plan.approvalStatus).toBe('');
    expect(energyLabel(plan.beams[0])).toBe('—');
    expect(gantryLabel(plan.beams[0])).toBe('—');
  });

  it('@links:SRS-065 @testing:T2 gives an arc its start and stop angles and direction, and marks a setup beam', () => {
    const plan = parse({
      beams: [
        { number: 1, name: 'Arc CW', gantry: [181, 0, 179], rotation: 'CW' },
        { number: 2, name: 'Arc CCW', gantry: [179, 0, ''], rotation: 'CC' },
        { number: 3, name: 'Setup AP', gantry: [0], rotation: 'NONE', deliveryType: 'SETUP' },
        { number: 4, name: 'Port', deliveryType: 'OPEN_PORTFILM' },
      ],
    });
    expect(gantryLabel(plan.beams[0])).toBe('181.0° → 179.0° CW');
    // The stop angle is the last control point that states one.
    expect(gantryLabel(plan.beams[1])).toBe('179.0° → 0.0° CCW');
    expect(plan.beams[2].rotation).toBeNull();
    expect(gantryLabel(plan.beams[2])).toBe('0.0°');
    expect(deliveryBadge(plan.beams[2])).toBe('Setup');
    expect(deliveryBadge(plan.beams[3])).toBe('OPEN_PORTFILM');
    expect(deliveryBadge(plan.beams[1])).toBeNull();
  });

  it('@links:SRS-065 @testing:T3 refuses an RT Ion Plan by its SOP class or its ion beam sequence', () => {
    const bySopClass = parseRtplanMetadata(makeTestPlanMetadata({ sopClassUID: '1.2.840.10008.5.1.4.1.1.481.8' }), '1.2.3.for');
    const bySequence = parseRtplanMetadata(makeTestPlanMetadata({ extra: { '300A03A2': seq({ '300A00C0': s('IS', 1) } as never) } }), '1.2.3.for');
    for (const result of [bySopClass, bySequence]) {
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toContain('RT Ion Plan');
    }
  });

  it('reads each beam isocenter, the patient position of its setup, table-top rotation and a moving couch', () => {
    const plan = parse({
      setups: [{ number: 1, position: 'hfs' }, { number: 2, position: 'FFP' }],
      beams: [
        { number: 1, name: 'A', isocenter: ['1.5', -2, '30'], setup: 2 },
        { number: 2, name: 'B', isocenter: [1, 2], setup: 1, tableTop: { pitch: 0 } },
        { number: 3, name: 'C', gantry: [181, 179], rotation: 'CW', couch: 0, couchPerPoint: [5], tableTop: { roll: 1 } },
      ],
    });
    expect(plan.beams[0]).toMatchObject({ isocenter: [1.5, -2, 30], patientPosition: 'FFP', tableTopRotated: false, couchMoves: false });
    expect(plan.beams[1]).toMatchObject({ isocenter: null, patientPosition: 'HFS', tableTopRotated: false });
    // Two setups and no reference: no position is guessed.
    expect(plan.beams[2]).toMatchObject({ patientPosition: '', tableTopRotated: true, couchMoves: true });
  });

  it('refuses a plan with another frame of reference and accepts one that states none', () => {
    const other = parseRtplanMetadata(makeTestPlanMetadata({ frameOfReferenceUID: '9.9.9' }), '1.2.3.for');
    expect(other.ok).toBe(false);
    if (!other.ok) expect(other.reason).toContain('different frame of reference');
    expect(parse({ frameOfReferenceUID: null }).frameOfReferenceUID).toBeNull();
  });
});

describe('referenceWithheldReason', () => {
  it('allows only a whole-plan dose to take the plan prescription as its reference', () => {
    expect(referenceWithheldReason('PLAN')).toBeNull();
    for (const summation of ['BEAM', 'FRACTION', 'MULTI_PLAN']) expect(referenceWithheldReason(summation)).toContain(`(${summation})`);
    expect(referenceWithheldReason('')).toContain('(not stated)');
  });
});
