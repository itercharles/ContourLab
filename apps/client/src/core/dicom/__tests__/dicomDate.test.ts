import { describe, expect, it } from 'vitest';
import { formatStudyDate } from '../dicomDate';

describe('formatStudyDate', () => {
  it('formats a DICOM date as YYYY-MM-DD', () => {
    expect(formatStudyDate('20260314')).toBe('2026-03-14');
  });

  it('accepts 29 February of a leap year only', () => {
    expect(formatStudyDate('20240229')).toBe('2024-02-29');
    expect(formatStudyDate('20260229')).toBeUndefined();
  });

  it('returns nothing for a missing, short or non-numeric date', () => {
    expect(formatStudyDate(undefined)).toBeUndefined();
    expect(formatStudyDate('')).toBeUndefined();
    expect(formatStudyDate('2026031')).toBeUndefined();
    expect(formatStudyDate('2026-03-14')).toBeUndefined();
    expect(formatStudyDate('abcdefgh')).toBeUndefined();
  });

  it('returns nothing for a date that is not on the calendar', () => {
    expect(formatStudyDate('20261340')).toBeUndefined();
    expect(formatStudyDate('20260431')).toBeUndefined();
    expect(formatStudyDate('00000000')).toBeUndefined();
  });
});
