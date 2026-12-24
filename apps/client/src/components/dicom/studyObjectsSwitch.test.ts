import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useStudyRtdose } from './useStudyRtdose';
import { useStudyRtplans } from './useStudyRtplans';

const mocks = vi.hoisted(() => ({ doses: vi.fn(), plans: vi.fn() }));
vi.mock('../../core/dicom/dicomWebClient', () => ({
  queryRtdoseInstancesForStudy: mocks.doses,
  queryRtplanInstancesForStudy: mocks.plans,
}));

const pending: Record<string, (value: unknown) => void> = {};
const hold = (study: string) => new Promise((resolve) => { pending[study] = resolve; });
const answer = (study: string, value: unknown) => act(async () => { pending[study](value); await Promise.resolve(); });

beforeEach(() => {
  mocks.doses.mockReset().mockImplementation(hold);
  mocks.plans.mockReset().mockImplementation(hold);
});

const cases = [
  { name: 'doses', use: (study: string) => useStudyRtdose(study).instances, value: (study: string): unknown => [{ sopInstanceUID: study }] },
  { name: 'plans', use: (study: string) => useStudyRtplans(study).listing, value: (study: string): unknown => ({ plans: [{ sopInstanceUID: study }], failures: [] }) },
];

describe.each(cases)('the $name listed for a study @links:SRS-059', ({ use, value }) => {
  it('are never those of the study shown before @testing:T8', async () => {
    const { result, rerender } = renderHook(({ study }) => use(study), { initialProps: { study: 'a' } });
    await answer('a', value('a'));
    expect(result.current).toEqual(value('a'));
    rerender({ study: 'b' });
    expect(result.current).toBeNull();
  });

  it('stay when the answer for the earlier study comes last @testing:T8', async () => {
    const { result, rerender } = renderHook(({ study }) => use(study), { initialProps: { study: 'a' } });
    rerender({ study: 'b' });
    await answer('b', value('b'));
    await answer('a', value('a'));
    expect(result.current).toEqual(value('b'));
  });
});
