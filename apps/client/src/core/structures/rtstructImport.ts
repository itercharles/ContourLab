import type { ContourSlice, OtherContour, Structure, StructureSet, StructureType } from '@contourlab/shared-types';
import { v4 as uuidv4 } from 'uuid';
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

function buildId(prefix: string, value: string | number): string {
  return `${prefix}-${String(value).replace(/[^a-z0-9_-]+/gi, '-')}`;
}

export function importRtstructDataset(
  dataset: RtstructDataset,
  referencedSeriesUID: string,
  sliceThickness_mm?: number
): StructureSet {
  const observationsByRoi = new Map<number, RtstructObservation>();
  for (const observation of dataset.RTROIObservationsSequence ?? []) {
    observationsByRoi.set(toNumber(observation.ReferencedROINumber), observation);
  }

  const contoursByRoi = new Map<number, RtstructRoiContour>();
  for (const roiContour of dataset.ROIContourSequence ?? []) {
    contoursByRoi.set(toNumber(roiContour.ReferencedROINumber), roiContour);
  }

  const structures: Structure[] = (dataset.StructureSetROISequence ?? []).map((roi, index) => {
    const roiNumber = toNumber(roi.ROINumber) || index + 1;
    const roiContour = contoursByRoi.get(roiNumber);
    const observation = observationsByRoi.get(roiNumber);
    const color = toNumberArray(roiContour?.ROIDisplayColor);
    const { contours, otherContours, unreadableContours } = sortContours(roiContour?.ContourSequence ?? []);

    const structure: Structure = {
      id: buildId('roi', roiNumber),
      name: roi.ROIName?.trim() || `ROI ${roiNumber}`,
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

export async function importRtstructArrayBuffer(
  buffer: ArrayBuffer,
  referencedSeriesUID: string,
  sliceThickness_mm?: number
): Promise<StructureSet> {
  const dcmjs = await import('dcmjs');
  const { DicomMessage, DicomMetaDictionary } = dcmjs.data;
  const dicomData = DicomMessage.readFile(buffer);
  const dataset = DicomMetaDictionary.naturalizeDataset(dicomData.dict) as RtstructDataset;
  return importRtstructDataset(dataset, referencedSeriesUID, sliceThickness_mm);
}
