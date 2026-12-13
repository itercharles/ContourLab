import { describe, expect, it } from 'vitest';
import { importRtdoseArrayBuffer, parseRtdoseDataset, partialSummationWarning, type RtdoseDataset } from './rtdoseImport';

const FOR = '1.2.840.for';

function dataset(overrides: Partial<RtdoseDataset> = {}): RtdoseDataset {
  const stored = new Uint16Array(2 * 3 * 2);
  stored.forEach((_, i) => { stored[i] = i * 10; });
  return {
    SOPInstanceUID: '1.2.dose',
    SeriesInstanceUID: '1.2.dose.series',
    SeriesDescription: 'Plan dose',
    FrameOfReferenceUID: FOR,
    DoseUnits: 'GY',
    DoseType: 'PHYSICAL',
    DoseSummationType: 'PLAN',
    DoseGridScaling: '0.001',
    Rows: 2,
    Columns: 3,
    NumberOfFrames: '2',
    BitsAllocated: 16,
    PixelRepresentation: 0,
    ImagePositionPatient: ['-10', '-20', '-30'],
    ImageOrientationPatient: [1, 0, 0, 0, 1, 0],
    PixelSpacing: [2, 3],
    GridFrameOffsetVector: '-30\\-27.5',
    PixelData: stored.buffer,
    ...overrides,
  };
}

function refusal(overrides: Partial<RtdoseDataset>, frame = FOR): string {
  const result = parseRtdoseDataset(dataset(overrides), frame);
  expect(result.ok).toBe(false);
  return result.ok ? '' : result.reason;
}

describe('parseRtdoseDataset', () => {
  it('converts stored values to Gy with the dose grid scaling and makes frame offsets relative @links:SRS-060 @testing:T1', () => {
    const result = parseRtdoseDataset(dataset(), FOR);
    if (!result.ok) throw new Error(result.reason);
    const { grid } = result;
    expect(grid.dimensions).toEqual([3, 2, 2]);
    expect(grid.frameOffsets).toEqual([0, 2.5]);
    expect(grid.origin).toEqual([-10, -20, -30]);
    expect(grid.pixelSpacing).toEqual([2, 3]);
    expect(grid.doseGy[7]).toBeCloseTo(0.07, 6);
    expect(grid.maxDoseGy).toBeCloseTo(0.11, 6);
  });

  it('reads 32-bit values', () => {
    const stored = new Uint32Array(12).fill(100000);
    const result = parseRtdoseDataset(dataset({ BitsAllocated: 32, PixelData: stored.buffer }), FOR);
    expect(result.ok && result.grid.doseGy[11]).toBeCloseTo(100, 4);
  });

  it('refuses relative units, missing frame offsets and an unreadable file with the reason @links:SRS-059 @testing:T3', async () => {
    expect(refusal({ DoseUnits: 'RELATIVE' })).toMatch(/relative units/);
    expect(refusal({ GridFrameOffsetVector: undefined })).toMatch(/Grid Frame Offset Vector/);
    const unreadable = await importRtdoseArrayBuffer(new Uint8Array([1, 2, 3, 4]).buffer, FOR);
    expect(unreadable.ok).toBe(false);
    expect(!unreadable.ok && unreadable.reason).toMatch(/could not be read/);
  });

  it('refuses an ERROR grid; shows a BEAM or FRACTION dose with the warning @links:SRS-059 @testing:T5', () => {
    expect(refusal({ DoseType: 'ERROR' })).toMatch(/uncertainty \(ERROR\)/);
    const beam = parseRtdoseDataset(dataset({ DoseSummationType: 'BEAM' }), FOR);
    expect(beam.ok && beam.grid.summationType).toBe('BEAM');
    expect(beam.ok && beam.grid.doseType).toBe('PHYSICAL');
    expect(partialSummationWarning('BEAM')).toMatch(/one beam/);
    expect(partialSummationWarning('FRACTION')).toMatch(/one fraction/);
    expect(partialSummationWarning('PLAN')).toBeNull();
    expect(partialSummationWarning('MULTI_PLAN')).toBeNull();
  });

  it('refuses a dose with a different or missing frame of reference @links:SYS-024 @testing:T2', () => {
    expect(refusal({}, '9.9.other')).toMatch(/different frame of reference/);
    expect(refusal({ FrameOfReferenceUID: '' })).toMatch(/no Frame of Reference UID/);
  });

  it('refuses a grid it cannot place or convert', () => {
    expect(refusal({ DoseGridScaling: undefined })).toMatch(/Dose Grid Scaling/);
    expect(refusal({ PixelRepresentation: 1 })).toMatch(/signed/);
    expect(refusal({ NumberOfFrames: 1, GridFrameOffsetVector: '0' })).toMatch(/single plane/);
    expect(refusal({ GridFrameOffsetVector: '0\\2\\4' })).toMatch(/2 frames but 3 frame offsets/);
    expect(refusal({ NumberOfFrames: 3, GridFrameOffsetVector: '0\\2\\1', PixelData: new Uint16Array(18).buffer })).toMatch(/one direction/);
    expect(refusal({ BitsAllocated: 8 })).toMatch(/8 bits/);
    expect(refusal({ PixelData: new Uint16Array(4).buffer })).toMatch(/shorter/);
    expect(refusal({ ImageOrientationPatient: undefined })).toMatch(/Image Orientation/);
    expect(refusal({ ImagePositionPatient: undefined })).toMatch(/Image Position/);
  });

  it('reads the plan the dose names, and null when it names none', () => {
    const named = parseRtdoseDataset(dataset({ ReferencedRTPlanSequence: [{ ReferencedSOPInstanceUID: ' 1.2.plan ' }] }), FOR);
    const single = parseRtdoseDataset(dataset({ ReferencedRTPlanSequence: { ReferencedSOPInstanceUID: '1.2.plan' } }), FOR);
    const none = parseRtdoseDataset(dataset(), FOR);
    const empty = parseRtdoseDataset(dataset({ ReferencedRTPlanSequence: [] }), FOR);
    expect(named.ok && named.grid.referencedPlanSopInstanceUID).toBe('1.2.plan');
    expect(single.ok && single.grid.referencedPlanSopInstanceUID).toBe('1.2.plan');
    expect(none.ok && none.grid.referencedPlanSopInstanceUID).toBeNull();
    expect(empty.ok && empty.grid.referencedPlanSopInstanceUID).toBeNull();
  });

  it('accepts decreasing frame offsets', () => {
    const result = parseRtdoseDataset(dataset({ GridFrameOffsetVector: [0, -2.5] }), FOR);
    expect(result.ok && result.grid.frameOffsets).toEqual([0, -2.5]);
  });
});
