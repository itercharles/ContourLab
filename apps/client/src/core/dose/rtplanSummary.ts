import type { RtPlanBeam, RtPlanControlPoint, RtPlanFractionGroup, RtPlanLimitingDevice, RtPlanSummary, RtPlanTarget } from '@contourlab/shared-types';
import { getSequenceItems, getStringValue, type DicomWebDataset } from '../dicom/dicomWebClient';

export type RtplanParseResult = { ok: true; plan: RtPlanSummary } | { ok: false; reason: string };

const RT_ION_PLAN_STORAGE = '1.2.840.10008.5.1.4.1.1.481.8';

const TAG = {
  sopClassUID: '00080016',
  sopInstanceUID: '00080018',
  frameOfReferenceUID: '00200052',
  label: '300A0002',
  name: '300A0003',
  intent: '300A000A',
  approvalStatus: '300E0002',
  referencedStructureSetSequence: '300C0060',
  referencedSOPInstanceUID: '00081155',
  doseReferenceSequence: '300A0010',
  doseReferenceNumber: '300A0012',
  doseReferenceDescription: '300A0016',
  doseReferenceType: '300A0020',
  targetPrescriptionDose: '300A0026',
  fractionGroupSequence: '300A0070',
  fractionGroupNumber: '300A0071',
  numberOfFractionsPlanned: '300A0078',
  referencedBeamSequence: '300C0004',
  referencedBeamNumber: '300C0006',
  beamMeterset: '300A0086',
  beamSequence: '300A00B0',
  ionBeamSequence: '300A03A2',
  treatmentMachineName: '300A00B2',
  beamNumber: '300A00C0',
  beamName: '300A00C2',
  radiationType: '300A00C6',
  treatmentDeliveryType: '300A00CE',
  controlPointSequence: '300A0111',
  nominalBeamEnergy: '300A0114',
  gantryAngle: '300A011E',
  gantryRotationDirection: '300A011F',
  beamLimitingDeviceAngle: '300A0120',
  patientSupportAngle: '300A0122',
  tableTopEccentricAngle: '300A0125',
  tableTopPitchAngle: '300A0140',
  tableTopRollAngle: '300A0144',
  isocenterPosition: '300A012C',
  patientSetupSequence: '300A0180',
  patientSetupNumber: '300A0182',
  patientPosition: '00185100',
  referencedPatientSetupNumber: '300C006A',
  sourceAxisDistance: '300A00B4',
  beamLimitingDeviceSequence: '300A00B6',
  beamLimitingDeviceType: '300A00B8',
  numberOfLeafJawPairs: '300A00BC',
  leafPositionBoundaries: '300A00BE',
  beamLimitingDevicePositionSequence: '300A011A',
  leafJawPositions: '300A011C',
  cumulativeMetersetWeight: '300A0134',
  finalCumulativeMetersetWeight: '300A010E',
} as const;

/** What shapes a beam besides jaws and leaves, by the attribute that says it is there. */
const ACCESSORIES: Array<{ count?: string; sequence?: string; name: string }> = [
  { count: '300A00D0', name: 'wedge' },
  { count: '300A00E0', name: 'compensator' },
  { count: '300A00ED', name: 'bolus' },
  { count: '300A00F0', name: 'block' },
  { sequence: '300A0107', name: 'applicator' },
];

const ANGLE_EPSILON = 1e-6;

/** A number as stored, or null when the attribute is absent, empty or not a finite number: never a default. */
function numberOrNull(dataset: DicomWebDataset, tag: string): number | null {
  const value = dataset[tag]?.Value?.[0];
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** All values of a numeric attribute; empty when one of them is not a finite number. */
function numbersOf(dataset: DicomWebDataset, tag: string): number[] {
  const values = dataset[tag]?.Value;
  if (!Array.isArray(values)) return [];
  const numbers = values.map((v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN));
  return numbers.every((v) => Number.isFinite(v)) ? numbers : [];
}

function limitingDevicesOf(item: DicomWebDataset): RtPlanLimitingDevice[] {
  return getSequenceItems(item, TAG.beamLimitingDeviceSequence).map((device) => ({
    type: getStringValue(device, TAG.beamLimitingDeviceType).toUpperCase(),
    pairs: numberOrNull(device, TAG.numberOfLeafJawPairs) ?? 0,
    boundaries: numbersOf(device, TAG.leafPositionBoundaries),
  }));
}

/** An attribute a later control point leaves out has not changed (PS3.3 C.8.8.14.5), so it is carried on; never a default. */
function controlPointsOf(items: DicomWebDataset[]): RtPlanControlPoint[] {
  let previous: RtPlanControlPoint | null = null;
  return items.map((point) => {
    const positions = { ...(previous?.positions ?? {}) };
    for (const device of getSequenceItems(point, TAG.beamLimitingDevicePositionSequence)) {
      positions[getStringValue(device, TAG.beamLimitingDeviceType).toUpperCase()] = numbersOf(device, TAG.leafJawPositions);
    }
    previous = {
      metersetWeight: numberOrNull(point, TAG.cumulativeMetersetWeight),
      gantry: numberOrNull(point, TAG.gantryAngle) ?? previous?.gantry ?? null,
      collimator: numberOrNull(point, TAG.beamLimitingDeviceAngle) ?? previous?.collimator ?? null,
      couch: numberOrNull(point, TAG.patientSupportAngle) ?? previous?.couch ?? null,
      isocenter: isocenterOf(point) ?? previous?.isocenter ?? null,
      positions,
    };
    return previous;
  });
}

function isocenterOf(point: DicomWebDataset): [number, number, number] | null {
  const values = point[TAG.isocenterPosition]?.Value;
  if (!Array.isArray(values) || values.length !== 3) return null;
  const xyz = values.map((v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN));
  return xyz.every((v) => Number.isFinite(v)) ? [xyz[0], xyz[1], xyz[2]] : null;
}

/** The patient position of the setup the beam refers to, or of the only setup when it refers to none. */
function patientPositionOf(item: DicomWebDataset, setups: DicomWebDataset[]): string {
  const reference = numberOrNull(item, TAG.referencedPatientSetupNumber);
  const setup = reference !== null
    ? setups.find((candidate) => numberOrNull(candidate, TAG.patientSetupNumber) === reference)
    : setups.length === 1 ? setups[0] : undefined;
  return setup ? getStringValue(setup, TAG.patientPosition).toUpperCase() : '';
}

function parseBeam(item: DicomWebDataset, setups: DicomWebDataset[]): RtPlanBeam {
  const controlPoints = getSequenceItems(item, TAG.controlPointSequence);
  const first = controlPoints[0] ?? {};
  const direction = getStringValue(first, TAG.gantryRotationDirection).toUpperCase();
  const rotation = direction === 'CW' || direction === 'CC' ? direction : null;
  let gantryStop: number | null = null;
  if (rotation) {
    for (let i = controlPoints.length - 1; i >= 0; i -= 1) {
      const angle = numberOrNull(controlPoints[i], TAG.gantryAngle);
      if (angle !== null) {
        gantryStop = angle;
        break;
      }
    }
  }
  return {
    number: numberOrNull(item, TAG.beamNumber),
    name: getStringValue(item, TAG.beamName),
    radiationType: getStringValue(item, TAG.radiationType).toUpperCase(),
    deliveryType: getStringValue(item, TAG.treatmentDeliveryType).toUpperCase(),
    machine: getStringValue(item, TAG.treatmentMachineName),
    energy: numberOrNull(first, TAG.nominalBeamEnergy),
    gantryStart: numberOrNull(first, TAG.gantryAngle),
    gantryStop,
    rotation,
    collimator: numberOrNull(first, TAG.beamLimitingDeviceAngle),
    couch: numberOrNull(first, TAG.patientSupportAngle),
    isocenter: isocenterOf(first),
    patientPosition: patientPositionOf(item, setups),
    tableTopRotated: controlPoints.some((point) =>
      [TAG.tableTopEccentricAngle, TAG.tableTopPitchAngle, TAG.tableTopRollAngle].some((tag) => {
        const angle = numberOrNull(point, tag);
        return angle !== null && Math.abs(angle) > ANGLE_EPSILON;
      })
    ),
    couchMoves: rotation !== null && controlPoints.slice(1).some((point) => {
      const couch = numberOrNull(point, TAG.patientSupportAngle);
      const start = numberOrNull(first, TAG.patientSupportAngle);
      return couch !== null && start !== null && Math.abs(couch - start) > ANGLE_EPSILON;
    }),
    sourceAxisDistance: numberOrNull(item, TAG.sourceAxisDistance),
    limitingDevices: limitingDevicesOf(item),
    controlPoints: controlPointsOf(controlPoints),
    finalMetersetWeight: numberOrNull(item, TAG.finalCumulativeMetersetWeight),
    accessories: ACCESSORIES.filter(({ count, sequence }) =>
      count ? (numberOrNull(item, count) ?? 0) > 0 : sequence !== undefined && getSequenceItems(item, sequence).length > 0
    ).map(({ name }) => name),
  };
}

/**
 * Summarises the DICOM JSON metadata of an RT Plan for display with the dose that names it (SYS-027,
 * SRS-065), or refuses it with the reason the dose panel shows. Values are read as stored.
 */
export function parseRtplanMetadata(dataset: DicomWebDataset, doseFrameOfReferenceUID: string): RtplanParseResult {
  if (getStringValue(dataset, TAG.sopClassUID) === RT_ION_PLAN_STORAGE || dataset[TAG.ionBeamSequence] !== undefined) {
    return { ok: false, reason: 'This is an RT Ion Plan; ion plans are not shown.' };
  }
  const frameOfReferenceUID = getStringValue(dataset, TAG.frameOfReferenceUID) || null;
  if (frameOfReferenceUID !== null && frameOfReferenceUID !== doseFrameOfReferenceUID.trim()) {
    return { ok: false, reason: 'The plan has a different frame of reference from the dose, so it is not the plan of this dose.' };
  }

  const targets: RtPlanTarget[] = getSequenceItems(dataset, TAG.doseReferenceSequence)
    .filter((item) => getStringValue(item, TAG.doseReferenceType).toUpperCase() === 'TARGET')
    .map((item) => ({
      doseReferenceNumber: numberOrNull(item, TAG.doseReferenceNumber),
      description: getStringValue(item, TAG.doseReferenceDescription),
      prescriptionDoseGy: numberOrNull(item, TAG.targetPrescriptionDose),
    }));

  const fractionGroups: RtPlanFractionGroup[] = getSequenceItems(dataset, TAG.fractionGroupSequence).map((group) => ({
    number: numberOrNull(group, TAG.fractionGroupNumber),
    fractionsPlanned: numberOrNull(group, TAG.numberOfFractionsPlanned),
    beams: getSequenceItems(group, TAG.referencedBeamSequence).map((ref) => ({
      beamNumber: numberOrNull(ref, TAG.referencedBeamNumber),
      metersetMU: numberOrNull(ref, TAG.beamMeterset),
    })),
  }));

  const structureSet = getSequenceItems(dataset, TAG.referencedStructureSetSequence)[0];

  return {
    ok: true,
    plan: {
      sopInstanceUID: getStringValue(dataset, TAG.sopInstanceUID),
      label: getStringValue(dataset, TAG.label),
      name: getStringValue(dataset, TAG.name),
      intent: getStringValue(dataset, TAG.intent),
      approvalStatus: getStringValue(dataset, TAG.approvalStatus).toUpperCase(),
      frameOfReferenceUID,
      referencedStructureSetSopInstanceUID: structureSet ? getStringValue(structureSet, TAG.referencedSOPInstanceUID) || null : null,
      targets,
      fractionGroups,
      beams: getSequenceItems(dataset, TAG.beamSequence).map((item) => parseBeam(item, getSequenceItems(dataset, TAG.patientSetupSequence))),
    },
  };
}

export const ABSENT = '—';

/** Nominal energy with its unit: MV for photons, MeV for every other radiation type. */
export function energyLabel(beam: RtPlanBeam): string {
  if (beam.energy === null) return ABSENT;
  return `${beam.energy} ${beam.radiationType === 'PHOTON' ? 'MV' : 'MeV'}`;
}

export function formatAngle(angle: number | null): string {
  return angle === null ? ABSENT : `${angle.toFixed(1)}°`;
}

/** Gantry as shown: one angle for a static beam, start to stop with the direction for an arc. */
export function gantryLabel(beam: RtPlanBeam): string {
  if (!beam.rotation) return formatAngle(beam.gantryStart);
  return `${formatAngle(beam.gantryStart)} → ${formatAngle(beam.gantryStop)} ${beam.rotation === 'CW' ? 'CW' : 'CCW'}`;
}

/** The badge of a beam that does not deliver treatment, or null for a treatment beam (SRS-065 T2). */
export function deliveryBadge(beam: RtPlanBeam): string | null {
  if (beam.deliveryType === '' || beam.deliveryType === 'TREATMENT') return null;
  return beam.deliveryType === 'SETUP' ? 'Setup' : beam.deliveryType;
}

/** Only a dose of the whole plan may take the plan's total prescription as its reference (SYS-027 T5). */
export function referenceWithheldReason(summationType: string): string | null {
  if (summationType === 'PLAN') return null;
  const covers = summationType === '' ? 'not stated' : summationType;
  return `This dose does not cover the whole plan (${covers}), so the plan's prescription cannot be its reference.`;
}

/** The fractions of a group in words; absent values stay absent. */
export function fractionGroupLabel(group: RtPlanSummary['fractionGroups'][number]): string {
  return `Fraction group ${group.number ?? ABSENT}: ${group.fractionsPlanned ?? ABSENT} fractions`;
}
