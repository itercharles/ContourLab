import { describe, expect, it } from 'vitest';
import { createDoseSampler, sampleDose } from './doseSampling';
import { importRtdoseArrayBuffer } from './rtdoseImport';
import planUrl from '../../../e2e/fixtures/dicom/rtdose/uncompressed/plan.dcm?inline';
import reversedUrl from '../../../e2e/fixtures/dicom/rtdose/uncompressed/reversed.dcm?inline';
import ffsUrl from '../../../e2e/fixtures/dicom/rtdose/ffs/plan.dcm?inline';

// The committed phantom doses (scripts/dev/make_phantom_dose.py): same analytic dose in every file.
const CENTRE = [0, 0, 16.5];
const analytic = ([x, y, z]: number[]) => 2 * (1 + (x - CENTRE[0]) / 30 + (y - CENTRE[1]) / 40 + (z - CENTRE[2]) / 50);
const SAMPLES = [[5, 4, 3.5], [-6.3, 3.1, -4.4], [3.2, -7.7, 8.9], [-9.5, -3, 3.3]].map((d) => d.map((v, a) => v + CENTRE[a]));

const FILES: Record<string, string> = {
  'uncompressed/plan.dcm': planUrl,
  'uncompressed/reversed.dcm': reversedUrl,
  'ffs/plan.dcm': ffsUrl,
};

function load(file: string): ArrayBuffer {
  const binary = atob(FILES[file].slice(FILES[file].indexOf(',') + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

describe('phantom RT Dose files place the analytic dose @links:SYS-024 @testing:T3', () => {
  for (const file of Object.keys(FILES)) {
    it(file, async () => {
      const buffer = load(file);
      // Check against the file's own frame of reference, as the loader does against the CT's.
      const dcmjs = await import('dcmjs');
      const dataset = dcmjs.data.DicomMetaDictionary.naturalizeDataset(dcmjs.data.DicomMessage.readFile(buffer).dict) as { FrameOfReferenceUID: string };
      const result = await importRtdoseArrayBuffer(buffer, dataset.FrameOfReferenceUID);
      if (!result.ok) throw new Error(result.reason);
      const sampler = createDoseSampler(result.grid);
      for (const point of SAMPLES) {
        const shown = sampleDose(sampler, point as [number, number, number]) as number;
        expect(Math.abs(shown - analytic(point)) / analytic(point)).toBeLessThan(0.005);
      }
    });
  }
});
