// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import type { ContourSlice, StructureSet } from '@contourlab/shared-types';
import { exportRtstructObject } from '../rtstructExport';
import { importRtstructArrayBuffer } from '../rtstructImport';
import { computeVolume } from '../VolumeCalculator';
import { DicomMetadataStore, type ImageMetadata } from '../../dicom/DicomMetadataStore';
import type { LoadedSeries } from '../../store/volumeStore';

// Runs the real dcmjs (no mock): the other RTSTRUCT tests mock it or bypass it, so a library
// upgrade is otherwise untested. Contour coordinates are deliberately fractional and negative.
const loadedSeries = {
  seriesUID: '1.2.826.0.1.3680043.8.498.1',
  cornerstoneVolumeId: 'vol-1',
  volume: {
    seriesUID: '1.2.826.0.1.3680043.8.498.1',
    dimensions: [1, 1, 2],
    spacing: [1, 1, 2.5],
    origin: [0, 0, 0],
    directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    pixelData: new Float32Array(0),
    windowCenter: 40,
    windowWidth: 400,
  },
  patient: {
    id: 'patient-1',
    mrn: 'PHANTOM-001',
    name: { given: 'Ada', family: 'Lovelace' },
    dateOfBirth: '1815-12-10',
    sex: 'F',
    studies: [],
  },
  study: { studyInstanceUID: '1.2.826.0.1.3680043.8.498.2', studyDate: '2026-04-11', series: [] },
  series: {
    seriesInstanceUID: '1.2.826.0.1.3680043.8.498.1',
    seriesDescription: 'Phantom CT',
    modality: 'CT',
    instances: [
      { sopInstanceUID: '1.2.826.0.1.3680043.8.498.10', instanceNumber: 1, imagePositionZ: -12.5 },
      { sopInstanceUID: '1.2.826.0.1.3680043.8.498.11', instanceNumber: 2, imagePositionZ: -10 },
    ],
  },
} as unknown as LoadedSeries;

const imageMetadata: ImageMetadata = {
  samplesPerPixel: 1,
  photometricInterpretation: 'MONOCHROME2',
  rows: 1,
  columns: 1,
  bitsAllocated: 16,
  bitsStored: 16,
  highBit: 15,
  pixelRepresentation: 0,
  imageOrientationPatient: [1, 0, 0, 0, 1, 0],
  imagePositionPatient: [0, 0, -12.5],
  rowPixelSpacing: 1,
  columnPixelSpacing: 1,
  sliceThickness: 2.5,
  sliceLocation: -12.5,
  frameOfReferenceUID: '1.2.826.0.1.3680043.8.498.3',
  modality: 'CT',
  seriesInstanceUID: '1.2.826.0.1.3680043.8.498.1',
  transferSyntaxUID: '1.2.840.10008.1.2.1',
};

const gtvPoints = [-10.125, 5.5, -12.5, 3.333333, -7.25, -12.5, 0.1, 12.0625, -12.5];
const oarPoints = [1.5, -2.25, -10, -4.75, 8.875, -10, 6.0625, 0.3125, -10];

const structureSet: StructureSet = {
  id: 'ss-roundtrip',
  label: 'Round trip',
  referencedSeriesUID: loadedSeries.seriesUID,
  version: 1,
  structures: [
    {
      id: 'roi-1',
      name: 'GTV',
      type: 'GTV',
      color: [255, 0, 10],
      contours: [{
        referencedSOPInstanceUID: '1.2.826.0.1.3680043.8.498.10',
        slicePosition: -12.5,
        points: new Float32Array(gtvPoints),
        isClosed: true,
      }],
      isVisible: true,
      isLocked: false,
      volume_cc: 0,
    },
    {
      id: 'roi-2',
      name: 'Cord',
      type: 'OAR',
      color: [0, 128, 255],
      contours: [{
        referencedSOPInstanceUID: '1.2.826.0.1.3680043.8.498.11',
        slicePosition: -10,
        points: new Float32Array(oarPoints),
        isClosed: true,
      }],
      isVisible: true,
      isLocked: false,
      volume_cc: 0,
    },
  ],
};

beforeEach(() => {
  DicomMetadataStore.clearImageMetadata();
  DicomMetadataStore.setImageMetadata('img-1', imageMetadata);
});

describe('RTSTRUCT export then import with the real dcmjs @links:SRS-010,SYS-006,SYS-007', () => {
  it('keeps names, types, colours, contour counts, references and fractional points', async () => {
    const exported = await exportRtstructObject(loadedSeries, structureSet);
    const buffer = await exported.blob.arrayBuffer();
    const imported = await importRtstructArrayBuffer(buffer, loadedSeries.seriesUID, 2.5);

    expect(imported.structures.map((s) => s.name)).toEqual(['GTV', 'Cord']);
    expect(imported.structures.map((s) => s.type)).toEqual(['GTV', 'OAR']);
    expect(imported.structures.map((s) => s.color)).toEqual([[255, 0, 10], [0, 128, 255]]);
    expect(imported.referencedSeriesUID).toBe(loadedSeries.seriesUID);

    const expected = [gtvPoints, oarPoints];
    imported.structures.forEach((structure, index) => {
      expect(structure.contours).toHaveLength(1);
      const contour = structure.contours[0];
      expect(contour.referencedSOPInstanceUID).toBe(
        structureSet.structures[index].contours[0].referencedSOPInstanceUID
      );
      expect(contour.points).toHaveLength(expected[index].length);
      expected[index].forEach((value, i) => {
        expect(contour.points[i]).toBeCloseTo(value, 4);
      });
    });
  });
});

describe('structures with holes @links:SRS-010', () => {
  const LOW = -12.5;
  const HIGH = -10;
  const box = (z: number, x0: number, y0: number, x1: number, y1: number): ContourSlice => ({
    referencedSOPInstanceUID: '',
    slicePosition: z,
    points: new Float32Array([x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z]),
    isClosed: true,
  });

  async function roundTrip(...structures: ContourSlice[][]) {
    const set: StructureSet = {
      ...structureSet,
      structures: structures.map((contours, index) => ({
        ...structureSet.structures[0], id: `roi-${index}`, name: `S${index}`, contours,
      })),
    };
    const buffer = await (await exportRtstructObject(loadedSeries, set)).blob.arrayBuffer();
    const { data } = await import('dcmjs');
    const file = data.DicomMetaDictionary.naturalizeDataset(data.DicomMessage.readFile(buffer).dict) as {
      ROIContourSequence: Array<{ ContourSequence: Array<{ ContourGeometricType: string }> }>;
    };
    return {
      types: file.ROIContourSequence.map((roi) => roi.ContourSequence.map((contour) => contour.ContourGeometricType)),
      read: await importRtstructArrayBuffer(buffer, loadedSeries.seriesUID, 2.5),
    };
  }

  it('writes every outline of a structure with a hole as XOR and reads the same structure back @testing:T17', async () => {
    const ring = [box(LOW, 0, 0, 20, 20), box(LOW, 5, 5, 15, 15), box(HIGH, 0, 0, 20, 20)];
    const innerFirst = [box(LOW, 5, 5, 15, 15), box(LOW, 0, 0, 20, 20)];
    const cross = [box(LOW, 0, 5, 20, 10), box(LOW, 5, 0, 10, 20)];
    const { types, read } = await roundTrip(ring, innerFirst, cross);

    expect(types).toEqual([ring, innerFirst, cross].map((contours) => contours.map(() => 'CLOSEDPLANAR_XOR')));
    expect(read.structures[0].contours.map((contour) => [...contour.points])).toEqual(ring.map((contour) => [...contour.points]));
    // (400 - 100) mm2 and 400 mm2, each 2.5 mm thick.
    expect(computeVolume(read.structures[0], 2.5)).toBeCloseTo(1.75, 6);
  });

  it('writes separate pieces, and outlines over one another on different slices, as closed outlines @testing:T18', async () => {
    const pieces = [box(LOW, 0, 0, 10, 10), box(LOW, 15, 0, 25, 10)];
    const stacked = [box(LOW, 0, 0, 20, 20), box(HIGH, 5, 5, 15, 15)];
    const { types } = await roundTrip(pieces, stacked);

    expect(types).toEqual([['CLOSED_PLANAR', 'CLOSED_PLANAR'], ['CLOSED_PLANAR', 'CLOSED_PLANAR']]);
  });
});
