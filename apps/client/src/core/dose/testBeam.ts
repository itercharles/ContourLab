import type { RtPlanBeam, RtPlanControlPoint } from '@contourlab/shared-types';

/** Test helper: a control point with jaws of 10 x 10 cm. */
export function testPoint(more: Partial<RtPlanControlPoint> = {}): RtPlanControlPoint {
  return { metersetWeight: 0, gantry: 0, collimator: 0, couch: 0, isocenter: [0, 0, 0], positions: { ASYMX: [-50, 50], ASYMY: [-50, 50] }, ...more };
}

/** Test helper: a static HFS photon beam of one open field, unless told otherwise. */
export function testBeam(more: Partial<RtPlanBeam> = {}): RtPlanBeam {
  return {
    number: 1, name: 'AP', radiationType: 'PHOTON', deliveryType: 'TREATMENT', machine: 'M', energy: 6, gantryStart: 0, gantryStop: null, rotation: null,
    collimator: 0, couch: 0, isocenter: [0, 0, 0], patientPosition: 'HFS', tableTopRotated: false, couchMoves: false, sourceAxisDistance: 1000,
    limitingDevices: [{ type: 'ASYMX', pairs: 1, boundaries: [] }, { type: 'ASYMY', pairs: 1, boundaries: [] }],
    controlPoints: [testPoint(), testPoint({ metersetWeight: 1 })], finalMetersetWeight: 1, accessories: [], ...more,
  };
}

/** Test helper: the same beam with a multileaf collimator of 4 pairs of 25 mm; one set of 8 leaf positions per control point. */
export function withLeaves(beam: RtPlanBeam, leaves: number[][], weights: number[]): RtPlanBeam {
  return {
    ...beam,
    limitingDevices: [...beam.limitingDevices, { type: 'MLCX', pairs: 4, boundaries: [-50, -25, 0, 25, 50] }],
    controlPoints: leaves.map((MLCX, i) => testPoint({ metersetWeight: weights[i], positions: { ASYMX: [-50, 50], ASYMY: [-50, 50], MLCX } })),
  };
}
