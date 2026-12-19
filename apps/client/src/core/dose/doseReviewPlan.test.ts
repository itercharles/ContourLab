import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDoseStore } from '../store/doseStore';
import { useVolumeStore, type LoadedSeries } from '../store/volumeStore';
import { installDoseReview, loadPlan, loadPlanForDose, loadRtdose, unloadPlan } from './doseReview';
import { makeTestPlanMetadata } from './testRtplan';
import { makeTestGrid } from './testDoseGrid';

const retrieve = vi.fn();
const importDose = vi.fn();
const findPlan = vi.fn();
vi.mock('../dicom/dicomWebClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../dicom/dicomWebClient')>()),
  retrieveDicomWebInstance: (...args: unknown[]) => retrieve(...args),
  findRtplanMetadata: (...args: unknown[]) => findPlan(...args),
}));
vi.mock('./rtdoseImport', () => ({ importRtdoseArrayBuffer: (...args: unknown[]) => importDose(...args) }));
vi.mock('../dicom/DicomMetadataStore', () => ({
  DicomMetadataStore: { getFirstImageMetadataForSeries: () => ({ frameOfReferenceUID: '1.2.3.for' }) },
}));

const REF = { studyInstanceUID: 'study', sopInstanceUID: 'plan-a' };
let uninstall: () => void = () => {};

beforeEach(() => {
  findPlan.mockReset();
  useDoseStore.getState().clear();
  useDoseStore.getState().unloadPlan();
  useVolumeStore.setState({ loadedSeries: [] as LoadedSeries[], activeSeriesUID: 'series-a' });
  uninstall = installDoseReview(() => ({ postMessage() {}, terminate() {}, onmessage: null }));
});
afterEach(() => uninstall());

const shown = () => {
  const plan = useDoseStore.getState().plan;
  return plan?.status === 'loaded' ? plan.plan.sopInstanceUID : plan?.status === 'none' ? plan.reason : plan?.status ?? null;
};

describe('a plan loaded on its own', () => {
  it('@links:SRS-071 @testing:T1 is shown with its values and no dose loaded', async () => {
    findPlan.mockResolvedValueOnce(makeTestPlanMetadata({ sopInstanceUID: 'plan-a' }));
    await loadPlan(REF);
    const state = useDoseStore.getState();
    expect(state.grid).toBeNull();
    expect(state.planAlone).toBe(true);
    expect(shown()).toBe('plan-a');
    expect(findPlan).toHaveBeenCalledWith('study', 'plan-a');
  });

  it('@links:SRS-071 @testing:T2 is replaced by another plan, and removed by unloading or by another image set', async () => {
    findPlan.mockResolvedValueOnce(makeTestPlanMetadata({ sopInstanceUID: 'plan-a' }));
    await loadPlan(REF);
    findPlan.mockResolvedValueOnce(makeTestPlanMetadata({ sopInstanceUID: 'plan-b' }));
    await loadPlan({ ...REF, sopInstanceUID: 'plan-b' });
    expect(shown()).toBe('plan-b');
    unloadPlan();
    expect(useDoseStore.getState().plan).toBeNull();
    findPlan.mockResolvedValueOnce(makeTestPlanMetadata({ sopInstanceUID: 'plan-a' }));
    await loadPlan(REF);
    useVolumeStore.setState({ activeSeriesUID: 'series-b' });
    expect(useDoseStore.getState().plan).toBeNull();
    expect(useDoseStore.getState().planAlone).toBe(false);
  });

  it('@links:SRS-071 @testing:T2 drops a read that is overtaken by another load', async () => {
    let resolveSlow: (value: unknown) => void = () => {};
    findPlan.mockImplementationOnce(() => new Promise((resolve) => { resolveSlow = resolve; }));
    const slow = loadPlan(REF);
    findPlan.mockResolvedValueOnce(makeTestPlanMetadata({ sopInstanceUID: 'plan-b' }));
    await loadPlan({ ...REF, sopInstanceUID: 'plan-b' });
    resolveSlow(makeTestPlanMetadata({ sopInstanceUID: 'plan-a' }));
    await slow;
    expect(shown()).toBe('plan-b');
  });

  it('@links:SRS-071 @testing:T3 stays when a dose that names it is loaded, and is replaced by a dose that names another plan', async () => {
    findPlan.mockResolvedValueOnce(makeTestPlanMetadata({ sopInstanceUID: 'plan-a' }));
    await loadPlan(REF);
    const naming = makeTestGrid({ sopInstanceUID: 'd1', referencedPlanSopInstanceUID: 'plan-a' });
    useDoseStore.getState().setGrid(naming, 'study');
    await loadPlanForDose(naming, 'study');
    expect(shown()).toBe('plan-a');
    expect(useDoseStore.getState().planAlone).toBe(true);
    expect(findPlan).toHaveBeenCalledTimes(1);
    // Unloading the dose leaves the plan shown on its own.
    useDoseStore.getState().clear();
    expect(shown()).toBe('plan-a');

    const other = makeTestGrid({ sopInstanceUID: 'd2', referencedPlanSopInstanceUID: 'plan-b' });
    useDoseStore.getState().setGrid(other, 'study');
    expect(useDoseStore.getState().plan).toBeNull();
    findPlan.mockResolvedValueOnce(makeTestPlanMetadata({ sopInstanceUID: 'plan-b' }));
    await loadPlanForDose(other, 'study');
    expect(shown()).toBe('plan-b');
    expect(useDoseStore.getState().planAlone).toBe(false);
  });

  it('@links:SRS-071 @testing:T3 the dose loaded through the repository keeps the plan', async () => {
    findPlan.mockResolvedValueOnce(makeTestPlanMetadata({ sopInstanceUID: 'plan-a' }));
    await loadPlan(REF);
    retrieve.mockResolvedValue(new ArrayBuffer(8));
    importDose.mockResolvedValueOnce({ ok: true, grid: makeTestGrid({ referencedPlanSopInstanceUID: 'plan-a' }) });
    await loadRtdose({ studyInstanceUID: 'study', seriesInstanceUID: 'd', sopInstanceUID: 'd1' });
    await vi.waitFor(() => expect(useDoseStore.getState().grid).not.toBeNull());
    expect(shown()).toBe('plan-a');
    expect(findPlan).toHaveBeenCalledTimes(1);
  });

  it('@links:SRS-071 @testing:T4 is refused with the reason when it cannot be read or is of another frame of reference', async () => {
    findPlan.mockRejectedValueOnce(new Error('Failed to query RT Plan metadata (500)'));
    await loadPlan(REF);
    expect(shown()).toBe('The RT Plan could not be read: Failed to query RT Plan metadata (500)');
    findPlan.mockResolvedValueOnce(makeTestPlanMetadata({ frameOfReferenceUID: '9.9.9' }));
    await loadPlan(REF);
    expect(shown()).toBe('The plan has a different frame of reference from the image set.');
    expect(useDoseStore.getState().plan?.status).toBe('none');
  });
});
