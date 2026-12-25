import type { ContourSlice, OtherContour, Structure, StructureSet, StructureType } from '@contourlab/shared-types';
import { v4 as uuidv4 } from 'uuid';
import { decodeText } from './rtstructText';
import { computeVolume } from './VolumeCalculator';

interface RtstructDataset {
  StructureSetLabel?: string;
  StructureSetName?: string;
  StructureSetROISequence?: RtstructRoi[];
  ROIContourSequence?: RtstructRoiContour[];
  RTROIObservationsSequence?: RtstructObservation[];
}

interface RtstructRoi {
  ROINumber?: number | string;
  ROIName?: string;
}

interface RtstructRoiContour {
  ReferencedROINumber?: number | string;
  ROIDisplayColor?: number[] | string[];
  ContourSequence?: RtstructContour[];
}

interface RtstructContour {
  ContourGeometricType?: string;
  ContourData?: number[] | string[];
  NumberOfContourPoints?: number | string;
  ContourImageSequence?: Array<{
    ReferencedSOPInstanceUID?: string;
  }>;
}

interface RtstructObservation {
  ReferencedROINumber?: number | string;
  RTROIInterpretedType?: string | null;
}

function toNumber(value: number | string | undefined): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function toNumberArray(values: number[] | string[] | undefined): number[] {
  if (!Array.isArray(values)) return [];
  return values
    .map((value) => (typeof value === 'number' ? value : Number(value)))
    .filter((value) => Number.isFinite(value));
}

/** The structure type, and the type as read when the software has none that stands for it. */
function mapRtRoiType(value: string | null | undefined): { type: StructureType; interpretedType?: string } {
  const type = value?.trim() ?? '';
  switch (type) {
    case 'GTV':
    case 'CTV':
    case 'PTV':
    case 'EXTERNAL':
    case 'AVOIDANCE':
    case 'SUPPORT':
      return { type };
    case 'ORGAN':
      return { type: 'OAR' };
    default:
      return { type: 'OAR', interpretedType: type };
  }
}

// A missing geometric type is read as an outline; outlines with holes (XOR) are stored as such here too.
const OUTLINE_TYPES = new Set(['', 'CLOSED_PLANAR', 'CLOSEDPLANAR_XOR']);

// The tilt up to which seriesGeometry.ts accepts an image series as axial (2.6 degrees), as rise over width.
const AXIAL_MAX_RISE = 0.045;
const AXIAL_ROUNDING_MM = 0.1;

/** False for an outline drawn in a sagittal, coronal or oblique plane, which has no single slice to lie on. */
function liesOnAxialSlice(points: number[]): boolean {
  const spread = (axis: number) => {
    let min = Infinity;
    let max = -Infinity;
    for (let index = axis; index < points.length; index += 3) {
      min = Math.min(min, points[index]);
      max = Math.max(max, points[index]);
    }
    return max - min;
  };
  return spread(2) <= Math.max(AXIAL_ROUNDING_MM, AXIAL_MAX_RISE * Math.max(spread(0), spread(1)));
}

function sortContours(sequence: RtstructContour[]): {
  contours: ContourSlice[];
  otherContours: OtherContour[];
  unreadableContours: number;
} {
  const contours: ContourSlice[] = [];
  const otherContours: OtherContour[] = [];
  let unreadableContours = 0;
  for (const contour of sequence) {
    const points = toNumberArray(contour.ContourData);
    if (
      points.length === 0 ||
      points.length % 3 !== 0 ||
      points.length < toNumber(contour.NumberOfContourPoints) * 3
    ) {
      unreadableContours += 1;
      continue;
    }
    const geometricType = contour.ContourGeometricType?.trim() ?? '';
    const referencedSOPInstanceUID = contour.ContourImageSequence?.[0]?.ReferencedSOPInstanceUID ?? '';
    if (OUTLINE_TYPES.has(geometricType) && points.length >= 9 && liesOnAxialSlice(points)) {
      contours.push({
        referencedSOPInstanceUID,
        slicePosition: getSlicePosition(points),
        points: new Float32Array(points),
        isClosed: true,
      });
    } else {
      otherContours.push({ geometricType: geometricType || 'CLOSED_PLANAR', points, referencedSOPInstanceUID });
    }
  }
  return { contours, otherContours, unreadableContours };
}

function getSlicePosition(points: number[]): number {
  const zValues: number[] = [];
  for (let index = 2; index < points.length; index += 3) {
    zValues.push(points[index]);
  }

  if (zValues.length === 0) return 0;
  return zValues.reduce((sum, z) => sum + z, 0) / zValues.length;
}

/** The structure set does not tell which contours belong to which structure; nothing is imported. */
export class RtstructImportError extends Error {
  constructor(reason: string) {
    super(`${reason} It cannot be told which contours belong to which structure, so nothing was loaded.`);
    this.name = 'RtstructImportError';
  }
}

/** Every whole number counts, 0 and negative ones too. */
function roiNumber(value: number | string | null | undefined): number | undefined {
  if (value === null || value === undefined || String(value).trim() === '') return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : undefined;
}

/** The structures with their ROI numbers, which must be there and be different from one another. */
function numberRois(rois: RtstructRoi[]): Array<{ number: number; name: string }> {
  const names = new Map<number, string>();
  return rois.map((roi, index) => {
    const number = roiNumber(roi.ROINumber);
    const label = roi.ROIName?.trim();
    if (number === undefined) {
      throw new RtstructImportError(`The structure "${label || `at position ${index + 1}`}" has no ROI number.`);
    }
    const name = label || `ROI ${number}`;
    const other = names.get(number);
    if (other !== undefined) {
      throw new RtstructImportError(`The structures "${other}" and "${name}" have the same ROI number ${number}.`);
    }
    names.set(number, name);
    return { number, name };
  });
}

/** One item for each ROI number; the contours of a structure may be spread over several items. */
function groupContours(items: RtstructRoiContour[], known: Set<number>): Map<number, RtstructRoiContour> {
  const byRoi = new Map<number, RtstructRoiContour>();
  for (const item of items) {
    const number = roiNumber(item.ReferencedROINumber);
    if (number === undefined || !known.has(number)) {
      if (!item.ContourSequence?.length) continue;
      throw new RtstructImportError(
        number === undefined
          ? 'The file holds contours without a ROI number.'
          : `The file holds contours for ROI number ${number}, which no structure has.`
      );
    }
    const earlier = byRoi.get(number);
    byRoi.set(number, {
      ...item,
      ROIDisplayColor: earlier?.ROIDisplayColor ?? item.ROIDisplayColor,
      ContourSequence: [...(earlier?.ContourSequence ?? []), ...(item.ContourSequence ?? [])],
    });
  }
  return byRoi;
}

function buildId(prefix: string, value: string | number): string {
  return `${prefix}-${String(value).replace(/[^a-z0-9_-]+/gi, '-')}`;
}

export function importRtstructDataset(
  dataset: RtstructDataset,
  referencedSeriesUID: string,
  sliceThickness_mm?: number
): StructureSet {
  const rois = numberRois(dataset.StructureSetROISequence ?? []);
  const contoursByRoi = groupContours(dataset.ROIContourSequence ?? [], new Set(rois.map((roi) => roi.number)));
  const observationsByRoi = new Map<number | undefined, RtstructObservation>();
  for (const observation of dataset.RTROIObservationsSequence ?? []) {
    observationsByRoi.set(roiNumber(observation.ReferencedROINumber), observation);
  }

  const structures: Structure[] = rois.map(({ number, name }) => {
    const roiContour = contoursByRoi.get(number);
    const observation = observationsByRoi.get(number);
    const color = toNumberArray(roiContour?.ROIDisplayColor);
    const { contours, otherContours, unreadableContours } = sortContours(roiContour?.ContourSequence ?? []);

    const structure: Structure = {
      id: buildId('roi', number),
      name,
      ...mapRtRoiType(observation?.RTROIInterpretedType),
      color: [
        color[0] ?? 255,
        color[1] ?? 255,
        color[2] ?? 0,
      ],
      contours,
      isVisible: true,
      isLocked: false,
      volume_cc: 0,
      ...(otherContours.length > 0 ? { otherContours } : {}),
      ...(unreadableContours > 0 ? { unreadableContours } : {}),
    };
    if (sliceThickness_mm && sliceThickness_mm > 0) {
      structure.volume_cc = computeVolume(structure, sliceThickness_mm);
    }
    return structure;
  });

  return {
    // Never made from the label: other versions and other patients' sets have the same one (SRS-073 T5).
    id: uuidv4(),
    label: dataset.StructureSetName || dataset.StructureSetLabel || 'Imported RTSTRUCT',
    referencedSeriesUID,
    structures,
    version: 1,
  };
}

/** The character set as the file declares it; dcmjs replaces the value by its own and keeps the one read beside it. */
function declaredCharacterSet(dict: Record<string, { _rawValue?: unknown }>): string | undefined {
  const raw = dict['00080005']?._rawValue;
  const first: unknown = Array.isArray(raw) ? raw[0] : raw;
  return typeof first === 'string' ? first.trim() || undefined : undefined;
}

/** dcmjs decodes the names inside sequences as Latin-1, and the label too when no character set is declared. */
function decodeNames(dataset: RtstructDataset, characterSet: string | undefined): void {
  for (const roi of dataset.StructureSetROISequence ?? []) {
    if (roi.ROIName) roi.ROIName = decodeText(roi.ROIName, characterSet);
  }
  if (characterSet) return;
  if (dataset.StructureSetName) dataset.StructureSetName = decodeText(dataset.StructureSetName, undefined);
  if (dataset.StructureSetLabel) dataset.StructureSetLabel = decodeText(dataset.StructureSetLabel, undefined);
}

export async function importRtstructArrayBuffer(
  buffer: ArrayBuffer,
  referencedSeriesUID: string,
  sliceThickness_mm?: number
): Promise<StructureSet> {
  const dcmjs = await import('dcmjs');
  const { DicomMessage, DicomMetaDictionary } = dcmjs.data;
  const dicomData = DicomMessage.readFile(buffer);
  const dataset = DicomMetaDictionary.naturalizeDataset(dicomData.dict) as RtstructDataset;
  decodeNames(dataset, declaredCharacterSet(dicomData.dict));
  return importRtstructDataset(dataset, referencedSeriesUID, sliceThickness_mm);
}
