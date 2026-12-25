// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import type { Structure, StructureSet, Volume } from '@contourlab/shared-types';
import { exportRtstructObject } from '../rtstructExport';
import { importRtstructArrayBuffer } from '../rtstructImport';
import { maskToContourSlices } from '../../contouring/sliceMask';
import { DicomMetadataStore, type ImageMetadata } from '../../dicom/DicomMetadataStore';
import type { LoadedSeries } from '../../store/volumeStore';

// Real dcmjs, no mock: what is written to the file and read back must be what was drawn and typed.

const SERIES = '1.2.826.0.1.3680043.8.498.1';
// A centred head scan: 512 pixels of 0.9 mm. The edge through the middle comes out as 2.8e-14, not 0.
const volume: Volume = {
  seriesUID: SERIES,
  dimensions: [512, 512, 1],
  spacing: [0.9, 0.9, 2.5],
  origin: [-229.95, -229.95, -12.5],
  directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  pixelData: new Float32Array(0),
  windowCenter: 40,
  windowWidth: 400,
};

function series(patientName = 'Lovelace^Ada'): LoadedSeries {
  return {
    seriesUID: SERIES,
    cornerstoneVolumeId: 'vol-1',
    volume,
    patient: { id: 'p', mrn: 'PHANTOM-001', name: { given: '', family: patientName }, dateOfBirth: '', studies: [] },
    study: { studyInstanceUID: '1.2.826.0.1.3680043.8.498.2', studyDate: '2026-04-11', series: [] },
    series: {
      seriesInstanceUID: SERIES,
      modality: 'CT',
      instances: [{ sopInstanceUID: '1.2.826.0.1.3680043.8.498.10', instanceNumber: 1, imagePositionZ: -12.5 }],
    },
  } as unknown as LoadedSeries;
}

function structureSet(overrides: Partial<Structure> = {}, label = 'Plan A'): StructureSet {
  return {
    id: 'set-1',
    label,
    referencedSeriesUID: SERIES,
    version: 1,
    structures: [{
      id: 'roi-1', name: 'GTV', type: 'GTV', color: [255, 0, 0], contours: [], isVisible: true, isLocked: false, volume_cc: 0,
      ...overrides,
    }],
  };
}

async function write(set: StructureSet, patientName?: string): Promise<ArrayBuffer> {
  return (await exportRtstructObject(series(patientName), set)).blob.arrayBuffer();
}

const read = (buffer: ArrayBuffer) => importRtstructArrayBuffer(buffer, SERIES);

/** The file as another system reads it. */
async function dataset(buffer: ArrayBuffer): Promise<Record<string, unknown>> {
  const { data } = await import('dcmjs');
  return data.DicomMetaDictionary.naturalizeDataset(data.DicomMessage.readFile(buffer).dict) as Record<string, unknown>;
}

const latin1 = (bytes: Uint8Array) => Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');

/** Replaces a text of the file by other bytes of the same length. */
function withBytes(buffer: ArrayBuffer, from: string, to: number[]): ArrayBuffer {
  const bytes = new Uint8Array(buffer.slice(0));
  let at = latin1(bytes).indexOf(from);
  expect(at).toBeGreaterThan(0);
  expect(to).toHaveLength(from.length);
  for (; at >= 0; at = latin1(bytes).indexOf(from, at + 1)) bytes.set(to, at);
  return bytes.buffer;
}

beforeEach(() => {
  DicomMetadataStore.clearImageMetadata();
  DicomMetadataStore.setImageMetadata('img-1', {
    frameOfReferenceUID: '1.2.826.0.1.3680043.8.498.3', seriesInstanceUID: SERIES, modality: 'CT',
  } as unknown as ImageMetadata);
});

describe('coordinates in the exported file @links:SRS-010', () => {
  it('keeps every point of an outline that runs along the middle of a centred scan @testing:T19', async () => {
    const mask = new Uint8Array(512 * 512);
    for (let j = 256; j < 260; j += 1) for (let i = 256; i < 260; i += 1) mask[j * 512 + i] = 1;
    const contours = maskToContourSlices(mask, volume, -12.5, '1.2.826.0.1.3680043.8.498.10');
    const drawn = Array.from(contours[0].points);
    expect(drawn.some((value) => value !== 0 && Math.abs(value) < 1e-6)).toBe(true);

    const back = (await read(await write(structureSet({ contours })))).structures[0].contours[0].points;
    drawn.forEach((value, index) => expect(Math.abs(back[index] - value)).toBeLessThan(1e-4));
  });

  it.each([1e-7, -1e-7, 2 ** -45, -(2 ** -44), 1.23456789012345e-5, -9.87654321098765, 99.99999999999997, -1234.5677490234375, 0.1, -0])(
    'writes %d so that it reads back the same @testing:T19', async (value) => {
      const otherContours = [{ geometricType: 'POINT', points: [value, 1, 2], referencedSOPInstanceUID: '' }];
      const back = (await read(await write(structureSet({ otherContours })))).structures[0].otherContours?.[0].points ?? [];
      expect(Math.abs(back[0] - value)).toBeLessThan(1e-9);
    }
  );
});

describe('names in the exported file @links:SRS-010', () => {
  it.each(['前列腺', 'Kohdealue ä', 'Опухоль', 'Rectum'])('reads the structure name %s back as typed @testing:T20', async (name) => {
    const back = await read(await write(structureSet({ name }, name)));
    expect(back.structures[0].name).toBe(name);
    expect(back.label).toBe(name);
  });

  it.each(['Mäkelä^Åke', '王^小明', 'Smith^John^A^Dr^Jr', 'PHANTOM', ''])('writes the patient name "%s" as read, in a declared character set @testing:T20', async (name) => {
    const file = await dataset(await write(structureSet(), name));
    const written = file.PatientName as Array<{ Alphabetic?: string }> | string | undefined;
    const text = Array.isArray(written) ? written[0]?.Alphabetic ?? '' : written ?? '';
    expect(text).toBe(name);
    expect(file.SpecificCharacterSet).toBe('ISO_IR 192');
  });
});

describe('names in a structure set of another system @links:SRS-075', () => {
  it('reads a structure name in the character set the file declares @testing:T5', async () => {
    // "ISO_IR 192" replaced by GB18030 (padded), and the name by the GB18030 bytes of 肿瘤.
    let buffer = await write(structureSet({ name: 'ABCD' }));
    buffer = withBytes(buffer, 'ISO_IR 192', [...'GB18030   '].map((c) => c.charCodeAt(0)));
    buffer = withBytes(buffer, 'ABCD', [0xd6, 0xd7, 0xc1, 0xf6]);
    expect((await read(buffer)).structures[0].name).toBe('肿瘤');
  });

  it('reads a Latin-1 name as declared @testing:T5', async () => {
    let buffer = await write(structureSet({ name: 'ABCD' }));
    buffer = withBytes(buffer, 'ISO_IR 192', [...'ISO_IR 100'].map((c) => c.charCodeAt(0)));
    buffer = withBytes(buffer, 'ABCD', [0x4b, 0xe4, 0x73, 0x69]);
    expect((await read(buffer)).structures[0].name).toBe('Käsi');
  });

  // Files written before the character set was declared hold UTF-8 all the same.
  it('reads names of a file that declares no character set as UTF-8, or else as Latin-1 @testing:T5', async () => {
    const { data } = await import('dcmjs');
    const undeclared = async (name: string, bytes?: number[]) => {
      const message = data.DicomMessage.readFile(await write(structureSet({ name: 'ABCD' }, name)));
      delete message.dict['00080005'];
      const buffer = message.write() as ArrayBuffer;
      return read(withBytes(buffer, 'ABCD', bytes ?? [...new TextEncoder().encode('äö')]));
    };
    const utf8 = await undeclared('Kohdealue ä');
    expect(utf8.structures[0].name).toBe('äö');
    expect(utf8.label).toBe('Kohdealue ä');
    expect((await undeclared('Set', [0x4b, 0xe4, 0x73, 0x69])).structures[0].name).toBe('Käsi');
  });
});
