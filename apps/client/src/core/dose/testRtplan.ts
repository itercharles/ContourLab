import type { DicomWebDataset, DicomWebSequenceItem } from '../dicom/dicomWebClient';

/** Test helper: DICOM JSON builders for RT Plan metadata as a DICOMweb server returns it. */
type Value = string | number;

export const s = (vr: string, ...values: Value[]) => ({ vr, Value: values });
export const seq = (...items: DicomWebSequenceItem[]) => ({ vr: 'SQ', Value: items });

export interface TestBeam {
  number: number;
  name: string;
  radiationType?: string;
  deliveryType?: string;
  machine?: string;
  energy?: Value;
  gantry?: Value[];          // one per control point; a single value for a static beam
  rotation?: string;
  collimator?: Value;
  couch?: Value;
  couchPerPoint?: Value[];   // couch angle of each later control point (arcs)
  isocenter?: Value[];
  setup?: number;            // ReferencedPatientSetupNumber
  tableTop?: { eccentric?: Value; pitch?: Value; roll?: Value; atPoint?: number };
}

export function beamItem(beam: TestBeam): DicomWebSequenceItem {
  const gantry = beam.gantry ?? [0];
  const controlPoints = gantry.map((angle, index) => {
    const point: DicomWebSequenceItem = { '300A011E': s('DS', angle) } as DicomWebSequenceItem;
    if (index === 0) {
      if (beam.energy !== undefined) point['300A0114'] = s('DS', beam.energy) as never;
      if (beam.rotation !== undefined) point['300A011F'] = s('CS', beam.rotation) as never;
      if (beam.collimator !== undefined) point['300A0120'] = s('DS', beam.collimator) as never;
      if (beam.couch !== undefined) point['300A0122'] = s('DS', beam.couch) as never;
      if (beam.isocenter !== undefined) point['300A012C'] = s('DS', ...beam.isocenter) as never;
    } else if (beam.couchPerPoint?.[index - 1] !== undefined) {
      point['300A0122'] = s('DS', beam.couchPerPoint[index - 1]) as never;
    }
    if (beam.tableTop && (beam.tableTop.atPoint ?? 0) === index) {
      if (beam.tableTop.eccentric !== undefined) point['300A0125'] = s('DS', beam.tableTop.eccentric) as never;
      if (beam.tableTop.pitch !== undefined) point['300A0140'] = s('FL', beam.tableTop.pitch) as never;
      if (beam.tableTop.roll !== undefined) point['300A0144'] = s('FL', beam.tableTop.roll) as never;
    }
    return point;
  });
  const item: Record<string, unknown> = {
    '300A00C0': s('IS', beam.number),
    '300A00C2': s('LO', beam.name),
    '300A00C6': s('CS', beam.radiationType ?? 'PHOTON'),
    '300A00B2': s('SH', beam.machine ?? 'TrueBeam1'),
    '300A0111': seq(...controlPoints),
  };
  if (beam.deliveryType !== undefined) item['300A00CE'] = s('CS', beam.deliveryType);
  if (beam.setup !== undefined) item['300C006A'] = s('IS', beam.setup);
  return item as DicomWebSequenceItem;
}

export interface TestPlanOptions {
  sopInstanceUID?: string;
  sopClassUID?: string;
  frameOfReferenceUID?: string | null;
  approvalStatus?: string | null;
  structureSetUID?: string | null;
  targets?: { number: number; description: string; doseGy?: Value; type?: string }[];
  groups?: { number: number; fractions?: Value; beams: { number: number; mu?: Value }[] }[];
  beams?: TestBeam[];
  setups?: { number: number; position: string }[];
  extra?: Record<string, unknown>;
}

export function makeTestPlanMetadata(options: TestPlanOptions = {}): DicomWebDataset {
  const dataset: Record<string, unknown> = {
    '00080016': s('UI', options.sopClassUID ?? '1.2.840.10008.5.1.4.1.1.481.5'),
    '00080018': s('UI', options.sopInstanceUID ?? '1.2.3.plan'),
    '00080060': s('CS', 'RTPLAN'),
    '300A0002': s('SH', 'PLAN1'),
    '300A0003': s('LO', 'Prostate 60/20'),
    '300A000A': s('CS', 'CURATIVE'),
  };
  if (options.frameOfReferenceUID !== null) dataset['00200052'] = s('UI', options.frameOfReferenceUID ?? '1.2.3.for');
  if (options.approvalStatus !== null) dataset['300E0002'] = s('CS', options.approvalStatus ?? 'APPROVED');
  if (options.structureSetUID) dataset['300C0060'] = seq({ '00081155': s('UI', options.structureSetUID) } as DicomWebSequenceItem);
  const targets = options.targets ?? [{ number: 1, description: 'PTV', doseGy: 60 }];
  dataset['300A0010'] = seq(
    ...targets.map((t) => {
      const item: Record<string, unknown> = {
        '300A0012': s('IS', t.number),
        '300A0016': s('LO', t.description),
        '300A0020': s('CS', t.type ?? 'TARGET'),
      };
      if (t.doseGy !== undefined) item['300A0026'] = s('DS', t.doseGy);
      return item as DicomWebSequenceItem;
    })
  );
  const groups = options.groups ?? [{ number: 1, fractions: 20, beams: [{ number: 1, mu: 100 }, { number: 2, mu: 120.5 }] }];
  dataset['300A0070'] = seq(
    ...groups.map((g) => {
      const item: Record<string, unknown> = {
        '300A0071': s('IS', g.number),
        '300C0004': seq(
          ...g.beams.map((b) => {
            const ref: Record<string, unknown> = { '300C0006': s('IS', b.number) };
            if (b.mu !== undefined) ref['300A0086'] = s('DS', b.mu);
            return ref as DicomWebSequenceItem;
          })
        ),
      };
      if (g.fractions !== undefined) item['300A0078'] = s('IS', g.fractions);
      return item as DicomWebSequenceItem;
    })
  );
  const beams = options.beams ?? [
    { number: 1, name: 'G0', energy: 6, gantry: [0], collimator: 0, couch: 0, deliveryType: 'TREATMENT' },
    { number: 2, name: 'G90', energy: 10, gantry: [90], collimator: 10, couch: 0, deliveryType: 'TREATMENT' },
  ];
  dataset['300A00B0'] = seq(...beams.map(beamItem));
  if (options.setups) {
    dataset['300A0180'] = seq(...options.setups.map((setup) => ({ '300A0182': s('IS', setup.number), '00185100': s('CS', setup.position) }) as DicomWebSequenceItem));
  }
  return { ...dataset, ...(options.extra ?? {}) } as DicomWebDataset;
}
