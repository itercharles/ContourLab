import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDoseStore } from '../../core/store/doseStore';
import { makeTestGrid } from '../../core/dose/testDoseGrid';
import RtdoseList from './RtdoseList';

const query = vi.fn();
const load = vi.fn();
const loadSecond = vi.fn();
vi.mock('../../core/dicom/dicomWebClient', () => ({ queryRtdoseInstancesForStudy: (...a: unknown[]) => query(...a) }));
vi.mock('../../core/dose/doseReview', () => ({ loadRtdose: (...a: unknown[]) => load(...a), loadSecondRtdose: (...a: unknown[]) => loadSecond(...a) }));
vi.mock('../../core/dicom/DicomMetadataStore', () => ({
  DicomMetadataStore: { getFirstImageMetadataForSeries: () => ({ frameOfReferenceUID: '1.2.3.for' }) },
}));

const base = { studyInstanceUID: 'study', seriesInstanceUID: 'dose-series', time: '' };

beforeEach(() => {
  query.mockResolvedValue([
    { ...base, sopInstanceUID: 'plan', description: 'Plan dose', date: '20261201', doseType: 'PHYSICAL', summationType: 'PLAN', frameOfReferenceUID: '1.2.3.for' },
    { ...base, sopInstanceUID: 'other', description: 'Old CT dose', date: '20261101', doseType: 'PHYSICAL', summationType: 'BEAM', frameOfReferenceUID: '9.9.9' },
  ]);
});

afterEach(() => {
  act(() => useDoseStore.getState().clear());
  vi.clearAllMocks();
});

describe('RtdoseList', () => {
  it('lists the study RT Doses with description, date, dose type and summation, marking another frame of reference @links:SRS-059 @testing:T1', async () => {
    render(<RtdoseList studyInstanceUID="study" seriesInstanceUID="series-a" />);
    await waitFor(() => expect(screen.getAllByTestId('rtdose-entry')).toHaveLength(2));
    const [plan, other] = screen.getAllByTestId('rtdose-entry').map((e) => e.textContent ?? '');
    expect(query).toHaveBeenCalledWith('study');
    expect(plan).toContain('Plan dose');
    expect(plan).toContain('2026-12-01');
    expect(plan).toContain('PHYSICAL');
    expect(plan).toContain('PLAN');
    expect(plan).not.toContain('other frame of reference');
    expect(other).toContain('BEAM');
    expect(other).toContain('other frame of reference');
  });

  it('loads the chosen dose and marks the loaded one', async () => {
    render(<RtdoseList studyInstanceUID="study" seriesInstanceUID="series-a" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Load dose Plan dose' }));
    expect(load).toHaveBeenCalledWith(expect.objectContaining({ sopInstanceUID: 'plan', studyInstanceUID: 'study' }));
    act(() => useDoseStore.getState().setGrid(makeTestGrid({ sopInstanceUID: 'plan' })));
    expect(screen.getAllByTestId('rtdose-entry')[0].textContent).toContain('LOADED');
  });

  it('says when the study has no RT Dose', async () => {
    query.mockResolvedValueOnce([]);
    render(<RtdoseList studyInstanceUID="study" seriesInstanceUID="series-a" />);
    expect(await screen.findByText('No RT Dose for this study.')).toBeTruthy();
  });
});

describe('RtdoseList, second dose', () => {
  it('@links:SRS-067 @testing:T1 offers each dose except the loaded first as a second dose, and only once a first dose is loaded', async () => {
    render(<RtdoseList studyInstanceUID="study" seriesInstanceUID="series-a" />);
    await screen.findByRole('button', { name: 'Load dose Plan dose' });
    expect(screen.queryByRole('button', { name: /as second dose/ })).toBeNull();
    act(() => useDoseStore.getState().setGrid(makeTestGrid({ sopInstanceUID: 'plan' })));
    expect(screen.queryByRole('button', { name: 'Use dose Plan dose as second dose' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Use dose Old CT dose as second dose' }));
    expect(loadSecond).toHaveBeenCalledWith(expect.objectContaining({ sopInstanceUID: 'other' }));
    act(() => useDoseStore.getState().setSecond(makeTestGrid({ sopInstanceUID: 'other' }), 'study'));
    expect(screen.getAllByTestId('rtdose-entry')[1].textContent).toContain('SECOND');
    expect(screen.getAllByTestId('rtdose-entry')[0].textContent).toContain('LOADED');
  });
});
