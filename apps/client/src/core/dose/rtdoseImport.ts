import type { DoseGrid } from '@contourlab/shared-types';

/** The naturalized RT Dose attributes the import reads (dcmjs naturalizeDataset names). */
export interface RtdoseDataset {
  SOPInstanceUID?: string;
  SeriesInstanceUID?: string;
  SeriesDescription?: string;
  FrameOfReferenceUID?: string;
  DoseUnits?: string;
  DoseType?: string;
  DoseSummationType?: string;
  DoseGridScaling?: number | string;
  Rows?: number | string;
  Columns?: number | string;
  NumberOfFrames?: number | string;
  BitsAllocated?: number | string;
  PixelRepresentation?: number | string;
  ImagePositionPatient?: Array<number | string>;
  ImageOrientationPatient?: Array<number | string>;
  PixelSpacing?: Array<number | string>;
  GridFrameOffsetVector?: Array<number | string> | number | string;
  PixelData?: ArrayBuffer | ArrayBuffer[] | ArrayBufferView;
  ReferencedRTPlanSequence?: Array<{ ReferencedSOPInstanceUID?: string }> | { ReferencedSOPInstanceUID?: string };
}

export type RtdoseImportResult = { ok: true; grid: DoseGrid } | { ok: false; reason: string };

const refuse = (reason: string): RtdoseImportResult => ({ ok: false, reason });

function num(value: number | string | undefined): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return Number.NaN;
}

function numbers(value: Array<number | string> | number | string | undefined): number[] {
  if (value === undefined) return [];
  const list = Array.isArray(value) ? value : String(value).split('\\');
  return list.map((entry) => num(entry));
}

function pixelBytes(pixelData: RtdoseDataset['PixelData']): Uint8Array | null {
  if (!pixelData) return null;
  if (Array.isArray(pixelData)) {
    const parts = pixelData.map((part) => new Uint8Array(part));
    const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
    const joined = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      joined.set(part, offset);
      offset += part.byteLength;
    }
    return joined;
  }
  if (pixelData instanceof ArrayBuffer) return new Uint8Array(pixelData);
  return new Uint8Array(pixelData.buffer, pixelData.byteOffset, pixelData.byteLength);
}

/**
 * Turns a naturalized RT Dose into a dose grid in Gy, or refuses it with the reason a user is shown
 * (SRS-059, RCM-020). Nothing is defaulted: a missing scaling, unit or geometry is a refusal.
 */
export function parseRtdoseDataset(dataset: RtdoseDataset, expectedFrameOfReferenceUID: string): RtdoseImportResult {
  const units = (dataset.DoseUnits ?? '').trim().toUpperCase();
  if (units !== 'GY') {
    return refuse(units === 'RELATIVE'
      ? 'The dose is in relative units, not Gy, so its values cannot be shown as dose.'
      : `The dose unit is "${units || 'missing'}", not Gy.`);
  }
  const doseType = (dataset.DoseType ?? '').trim().toUpperCase();
  if (doseType === 'ERROR') {
    return refuse('This RT Dose is an uncertainty (ERROR) grid, not a dose, so it is not shown.');
  }
  const frameOfReferenceUID = (dataset.FrameOfReferenceUID ?? '').trim();
  if (!frameOfReferenceUID) {
    return refuse('The dose has no Frame of Reference UID, so it cannot be placed on the images.');
  }
  if (frameOfReferenceUID !== expectedFrameOfReferenceUID.trim()) {
    return refuse('The dose has a different frame of reference from the open image set, so it belongs to other images.');
  }
  const scaling = num(dataset.DoseGridScaling);
  if (!Number.isFinite(scaling) || scaling <= 0) {
    return refuse('The dose has no valid Dose Grid Scaling, so its values cannot be converted to Gy.');
  }
  const rows = num(dataset.Rows);
  const columns = num(dataset.Columns);
  const frames = dataset.NumberOfFrames === undefined ? 1 : num(dataset.NumberOfFrames);
  if (!(rows > 0) || !(columns > 0) || !(frames > 0)) {
    return refuse('The dose grid has no valid rows, columns or frame count.');
  }
  if (frames < 2) {
    return refuse('The dose is a single plane (2D); only 3D dose grids can be reviewed.');
  }
  const bits = num(dataset.BitsAllocated);
  if (bits !== 16 && bits !== 32) {
    return refuse(`The dose uses ${Number.isFinite(bits) ? bits : 'unknown'} bits per value; only 16 or 32 are supported.`);
  }
  if (num(dataset.PixelRepresentation) === 1) {
    return refuse('The dose values are signed; a dose grid must not hold negative values.');
  }
  const position = numbers(dataset.ImagePositionPatient);
  const orientation = numbers(dataset.ImageOrientationPatient);
  const spacing = numbers(dataset.PixelSpacing);
  if (position.length !== 3 || position.some((v) => !Number.isFinite(v))) {
    return refuse('The dose has no Image Position (Patient), so it cannot be placed on the images.');
  }
  if (orientation.length !== 6 || orientation.some((v) => !Number.isFinite(v))) {
    return refuse('The dose has no Image Orientation (Patient), so it cannot be placed on the images.');
  }
  if (spacing.length !== 2 || spacing.some((v) => !(v > 0))) {
    return refuse('The dose has no valid Pixel Spacing.');
  }
  const offsets = numbers(dataset.GridFrameOffsetVector);
  if (offsets.length === 0 || offsets.some((v) => !Number.isFinite(v))) {
    return refuse('The dose has no Grid Frame Offset Vector, so its frames cannot be placed.');
  }
  if (offsets.length !== frames) {
    return refuse(`The dose has ${frames} frames but ${offsets.length} frame offsets.`);
  }
  // Offsets are either relative to the first frame or absolute positions; either way the step
  // between frames is what places them, and it must run one way only.
  const relative = offsets.map((v) => v - offsets[0]);
  const steps = relative.slice(1).map((v, i) => v - relative[i]);
  if (!(steps.every((d) => d > 0) || steps.every((d) => d < 0))) {
    return refuse('The dose frame offsets do not run in one direction, so its frames cannot be placed.');
  }
  const bytes = pixelBytes(dataset.PixelData);
  const count = rows * columns * frames;
  if (!bytes || bytes.byteLength < count * (bits / 8)) {
    return refuse('The dose pixel data is shorter than its rows, columns and frames require.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const doseGy = new Float32Array(count);
  let maxDoseGy = 0;
  let minDoseGy = Infinity;
  for (let i = 0; i < count; i += 1) {
    const stored = bits === 16 ? view.getUint16(i * 2, true) : view.getUint32(i * 4, true);
    const gy = stored * scaling;
    doseGy[i] = gy;
    if (gy > maxDoseGy) maxDoseGy = gy;
    if (gy < minDoseGy) minDoseGy = gy;
  }

  return {
    ok: true,
    grid: {
      sopInstanceUID: dataset.SOPInstanceUID ?? '',
      seriesInstanceUID: dataset.SeriesInstanceUID ?? '',
      frameOfReferenceUID,
      description: (dataset.SeriesDescription ?? '').trim(),
      doseType: doseType || 'PHYSICAL',
      summationType: (dataset.DoseSummationType ?? '').trim().toUpperCase(),
      dimensions: [columns, rows, frames],
      origin: [position[0], position[1], position[2]],
      rowDirection: [orientation[0], orientation[1], orientation[2]],
      columnDirection: [orientation[3], orientation[4], orientation[5]],
      pixelSpacing: [spacing[0], spacing[1]],
      frameOffsets: relative,
      doseGy,
      maxDoseGy,
      minDoseGy: count > 0 ? minDoseGy : 0,
      referencedPlanSopInstanceUID: referencedPlan(dataset.ReferencedRTPlanSequence),
      derived: null,
    },
  };
}

/** The SOP Instance UID of the plan the dose names (SYS-027), or null when it names none. */
function referencedPlan(sequence: RtdoseDataset['ReferencedRTPlanSequence']): string | null {
  const first = Array.isArray(sequence) ? sequence[0] : sequence;
  const uid = (first?.ReferencedSOPInstanceUID ?? '').trim();
  return uid || null;
}

/** A summation other than the whole plan, with the words the warning uses (SRS-059). */
export function partialSummationWarning(summationType: string): string | null {
  switch (summationType) {
    case 'PLAN':
    case 'MULTI_PLAN':
    case '':
      return null;
    case 'BEAM':
    case 'BEAM_SESSION':
      return 'This dose is for one beam, not the whole plan.';
    case 'FRACTION':
    case 'FRACTION_SESSION':
      return 'This dose is for one fraction, not the whole plan.';
    case 'CONTROL_POINT':
      return 'This dose is for one control point, not the whole plan.';
    default:
      return `This dose covers ${summationType.toLowerCase().replace(/_/g, ' ')}, not the whole plan.`;
  }
}

export async function importRtdoseArrayBuffer(buffer: ArrayBuffer, expectedFrameOfReferenceUID: string): Promise<RtdoseImportResult> {
  try {
    const dcmjs = await import('dcmjs');
    const { DicomMessage, DicomMetaDictionary } = dcmjs.data;
    const dicomData = DicomMessage.readFile(buffer);
    const dataset = DicomMetaDictionary.naturalizeDataset(dicomData.dict) as RtdoseDataset;
    return parseRtdoseDataset(dataset, expectedFrameOfReferenceUID);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return refuse(`The RT Dose could not be read: ${message}`);
  }
}
