import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDoseStore } from '../store/doseStore';
import { useVolumeStore, type LoadedSeries } from '../store/volumeStore';
import { installDoseReview, loadRtdose } from './doseReview';
import { makeTestGrid } from './testDoseGrid';

const mocks = vi.hoisted(() => ({ retrieve: vi.fn(), importDose: vi.fn() }));
vi.mock('../dicom/dicomWebClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../dicom/dicomWebClient')>()),
  retrieveDicomWebInstance: mocks.retrieve,
}));
vi.mock('./rtdoseImport', () => ({ importRtdoseArrayBuffer: mocks.importDose }));

const ref = (sop: string) => ({ studyInstanceUID: 'study', seriesInstanceUID: 'dose', sopInstanceUID: sop });
const switchTo = (uid: string) => useVolumeStore.setState({ activeSeriesUID: uid });
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

let uninstall = () => {};
beforeEach(() => {
  useDoseStore.getState().clear();
  useDoseStore.setState({ selectedStructureIds: [], goals: [], plan: null });
  useVolumeStore.setState({ loadedSeries: [] as LoadedSeries[], activeSeriesUID: 'a' });
  mocks.retrieve.mockReset().mockResolvedValue(new ArrayBuffer(8));
  mocks.importDose.mockReset();
  uninstall = installDoseReview(() => ({ postMessage() {}, onmessage: null, terminate() {} }));
});
afterEach(() => uninstall());

describe('a dose still being loaded when the image set changes @links:SRS-059', () => {
  it('is not put on the other image set when the change comes while the file is read @testing:T7', async () => {
    const parse = deferred<unknown>();
    mocks.importDose.mockReturnValue(parse.promise);
    const load = loadRtdose(ref('1'));
    await vi.waitFor(() => expect(mocks.importDose).toHaveBeenCalled());
    switchTo('b');
    parse.resolve({ ok: true, grid: makeTestGrid() });
    await load;
    expect(useDoseStore.getState().grid).toBeNull();
  });

  it('does not leave the dose list waiting @testing:T7', async () => {
    const download = deferred<ArrayBuffer>();
    mocks.retrieve.mockReturnValue(download.promise);
    const load = loadRtdose(ref('1'));
    switchTo('b');
    download.resolve(new ArrayBuffer(8));
    await load;
    expect(useDoseStore.getState().loading).toBe(false);
  });

  it('does not report its failure on the other image set @testing:T7', async () => {
    const download = deferred<ArrayBuffer>();
    mocks.retrieve.mockReturnValue(download.promise);
    const load = loadRtdose(ref('1'));
    switchTo('b');
    download.reject(new Error('connection lost'));
    await load;
    expect(useDoseStore.getState().loadError).toBeNull();
  });

  it('does not take the place of a dose asked for later @testing:T7', async () => {
    const first = deferred<ArrayBuffer>();
    mocks.retrieve.mockReturnValueOnce(first.promise);
    mocks.importDose.mockImplementation(async (buffer: ArrayBuffer) => ({ ok: true, grid: makeTestGrid({ sopInstanceUID: String(buffer.byteLength) }) }));
    const slow = loadRtdose(ref('1'));
    switchTo('b');
    switchTo('a');
    mocks.retrieve.mockResolvedValueOnce(new ArrayBuffer(2));
    await loadRtdose(ref('2'));
    first.resolve(new ArrayBuffer(1));
    await slow;
    expect(useDoseStore.getState().grid?.sopInstanceUID).toBe('2');
  });
});

it('the structures chosen for the DVH do not carry over to another image set, whose structures can have the same ids @links:SRS-059 @testing:T7', () => {
  useDoseStore.getState().toggleStructure('roi-1');
  switchTo('b');
  expect(useDoseStore.getState().selectedStructureIds).toEqual([]);
});
