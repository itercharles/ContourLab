// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import type { Structure, StructureSet } from '@contourlab/shared-types';
import { DicomMetadataStore, type ImageMetadata } from '../../dicom/DicomMetadataStore';
import { useStructureStore } from '../../store/structureStore';
import type { LoadedSeries } from '../../store/volumeStore';
import { analyzeContourQuality } from '../contourQuality';
import { exportRtstructObject } from '../rtstructExport';
import { importRtstructArrayBuffer, importRtstructDataset } from '../rtstructImport';
import { analyzeRtssQuality } from '../rtssQuality';
import { exportStructureSets, importStructureSets } from '../structurePersistence';
import { StructureSetManager } from '../StructureSetManager';

const SERIES = '1.2.826.0.1.3680043.8.498.1';
const IMAGE = '1.2.826.0.1.3680043.8.498.10';

const loadedSeries = {
  seriesUID: SERIES,
  volume: { spacing: [1, 1, 2.5] },
  patient: { id: 'p', mrn: 'PHANTOM-001', name: { given: 'Ada', family: 'Lovelace' }, studies: [] },
  study: { studyInstanceUID: '1.2.826.0.1.3680043.8.498.2', studyDate: '2026-04-11', series: [] },
  series: {
    seriesInstanceUID: SERIES,
    modality: 'CT',
    instances: [{ sopInstanceUID: IMAGE, instanceNumber: 1, imagePositionZ: -12.5 }],
  },
} as unknown as LoadedSeries;

const square = [0, 0, -12.5, 20, 0, -12.5, 20, 20, -12.5, 0, 20, -12.5];
const line = [1, 1, -12.5, 5, 1, -12.5, 9, 4, -10, 12, 8, -10];
const isocentre = [-1.23456789, 170.1, -12.5];

const contour = (type: string | undefined, data: number[], image?: string) => ({
  ContourGeometricType: type,
  NumberOfContourPoints: data.length / 3,
  ContourData: data,
  ...(image ? { ContourImageSequence: [{ ReferencedSOPInstanceUID: image }] } : {}),
});

/** One ROI for each entry, as another system could have written it. */
const file = (rois: Array<{ name: string; type?: string | null; contours: object[] }>) => ({
  StructureSetLabel: 'Other system',
  StructureSetROISequence: rois.map((roi, index) => ({ ROINumber: index + 1, ROIName: roi.name })),
  ROIContourSequence: rois.map((roi, index) => ({ ReferencedROINumber: index + 1, ContourSequence: roi.contours })),
  RTROIObservationsSequence: rois.map((roi, index) => ({ ReferencedROINumber: index + 1, RTROIInterpretedType: roi.type })),
}) as unknown as Parameters<typeof importRtstructDataset>[0];

const otherSystem = () => importRtstructDataset(file([
  { name: 'ISO', type: 'MARKER', contours: [contour('POINT', isocentre)] },
  { name: 'Wire', type: 'CAVITY', contours: [contour('OPEN_NONPLANAR', line, IMAGE)] },
  { name: 'PTV', type: 'PTV', contours: [contour('CLOSED_PLANAR', square, IMAGE), contour('CLOSED_PLANAR', [3, 3, -12.5])] },
  { name: 'Untyped', type: null, contours: [contour('CLOSED_PLANAR', square, IMAGE)] },
]), SERIES, 2.5);

const named = (set: StructureSet, name: string): Structure => set.structures.find((s) => s.name === name)!;

async function exported(set: StructureSet): Promise<ArrayBuffer> {
  return (await exportRtstructObject(loadedSeries, set)).blob.arrayBuffer();
}

beforeEach(() => {
  DicomMetadataStore.clearImageMetadata();
  DicomMetadataStore.setImageMetadata('img-1', {
    frameOfReferenceUID: '1.2.826.0.1.3680043.8.498.3',
    seriesInstanceUID: SERIES,
  } as ImageMetadata);
});

describe('parts of an RTSTRUCT that cannot be edited @links:SRS-074', () => {
  it('keeps points, open lines and too short outlines apart from the outlines @testing:T1', () => {
    const set = otherSystem();

    expect(named(set, 'ISO').contours).toEqual([]);
    expect(named(set, 'ISO').otherContours).toEqual([
      { geometricType: 'POINT', points: isocentre, referencedSOPInstanceUID: '' },
    ]);
    expect(named(set, 'Wire').contours).toEqual([]);
    expect(named(set, 'Wire').otherContours).toEqual([
      { geometricType: 'OPEN_NONPLANAR', points: line, referencedSOPInstanceUID: IMAGE },
    ]);
    expect(named(set, 'PTV').contours).toHaveLength(1);
    expect(named(set, 'PTV').otherContours).toEqual([
      { geometricType: 'CLOSED_PLANAR', points: [3, 3, -12.5], referencedSOPInstanceUID: '' },
    ]);
    // 20 mm x 20 mm x 2.5 mm; nothing else has a volume.
    expect(set.structures.map((s) => s.volume_cc)).toEqual([0, 0, 1, 1]);
  });

  it('reads a contour with no geometric type, and one with holes, as an outline @testing:T1', () => {
    const [structure] = importRtstructDataset(file([
      { name: 'PTV', type: 'PTV', contours: [contour(undefined, square), contour('CLOSEDPLANAR_XOR', square)] },
    ]), SERIES).structures;

    expect(structure.contours).toHaveLength(2);
    expect(structure).not.toHaveProperty('otherContours');
    expect(structure).not.toHaveProperty('interpretedType');
  });

  it('writes them back unchanged @testing:T2 @testing:T3', async () => {
    const before = otherSystem();
    const buffer = await exported(before);
    const after = await importRtstructArrayBuffer(buffer, SERIES, 2.5);

    expect(after.structures.map((s) => s.name)).toEqual(before.structures.map((s) => s.name));
    expect(after.structures.map((s) => s.otherContours)).toEqual(before.structures.map((s) => s.otherContours));
    expect(after.structures.map((s) => s.contours.length)).toEqual([0, 0, 1, 1]);

    const { data } = await import('dcmjs');
    const written = data.DicomMetaDictionary.naturalizeDataset(data.DicomMessage.readFile(buffer).dict) as {
      ROIContourSequence: Array<{ ContourSequence: Array<{ ContourGeometricType: string; ContourImageSequence?: unknown }> }>;
      RTROIObservationsSequence: Array<{ RTROIInterpretedType?: string | null }>;
    };
    expect(written.ROIContourSequence.map((roi) => roi.ContourSequence.map((c) => c.ContourGeometricType)))
      .toEqual([['POINT'], ['OPEN_NONPLANAR'], ['CLOSED_PLANAR', 'CLOSED_PLANAR'], ['CLOSED_PLANAR']]);
    // The point lies on an image of the series, but named none.
    expect(written.ROIContourSequence[0].ContourSequence[0].ContourImageSequence).toBeUndefined();
    expect(written.ROIContourSequence[1].ContourSequence[0].ContourImageSequence).toBeDefined();
    expect(written.RTROIObservationsSequence.map((o) => o.RTROIInterpretedType || '')).toEqual(['MARKER', 'CAVITY', 'PTV', '']);
  });

  it('keeps them in a local draft @testing:T4', () => {
    const before = otherSystem();
    const draft = JSON.stringify(exportStructureSets([before], before.id, null));

    expect(importStructureSets(draft).structureSets[0].structures).toEqual(before.structures);
  });

  it('keeps them in a duplicate @testing:T4', () => {
    const set = otherSystem();
    useStructureStore.setState({ structureSets: [set], activeStructureSetId: set.id });

    const copy = StructureSetManager.duplicateStructure(set.id, named(set, 'ISO').id);

    expect(copy.otherContours).toEqual(named(set, 'ISO').otherContours);
    expect(copy.interpretedType).toBe('MARKER');
  });

  it('counts contours with incomplete coordinates instead of dropping them unnoticed @testing:T7', () => {
    const [structure] = importRtstructDataset(file([{
      name: 'PTV',
      type: 'PTV',
      contours: [
        contour('CLOSED_PLANAR', square),
        { ...contour('CLOSED_PLANAR', square), NumberOfContourPoints: 9 },
        contour('CLOSED_PLANAR', square.slice(0, -1)),
        contour('POINT', []),
      ],
    }]), SERIES).structures;

    expect(structure.contours).toHaveLength(1);
    expect(structure.unreadableContours).toBe(3);
  });

  it('does not call a structure empty that holds only a point @testing:T8', () => {
    const set = otherSystem();

    expect(analyzeRtssQuality(set).issues.filter((issue) => issue.type === 'empty-roi')).toEqual([]);
    expect(analyzeContourQuality(named(set, 'ISO')).issues).toEqual([]);
    expect(analyzeContourQuality({ ...named(set, 'ISO'), otherContours: undefined }).issues).toHaveLength(1);
  });
});
