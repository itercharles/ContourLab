import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { StructureSet } from '@contourlab/shared-types';
import DicomRepoPanel from './DicomRepoPanel';
import StructurePanel from '../structures/StructurePanel';
import { useActivityStore } from '../../core/store/activityStore';
import { useStructureStore } from '../../core/store/structureStore';
import { useUIStore } from '../../core/store/uiStore';
import { useVolumeStore, type LoadedSeries } from '../../core/store/volumeStore';

const mocks = vi.hoisted(() => ({
  series: vi.fn(),
  loadSeries: vi.fn(),
  rtstructs: vi.fn(),
  retrieve: vi.fn(),
  importRtstruct: vi.fn(),
  loadDraft: vi.fn(),
  saveDraft: vi.fn(),
}));

vi.mock('../../core/dicom/dicomWebClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../core/dicom/dicomWebClient')>()),
  queryDicomWebSeries: mocks.series,
  loadSeriesFromDicomWeb: mocks.loadSeries,
  queryRtstructInstancesForStudy: mocks.rtstructs,
  queryRtplanInstancesForStudy: vi.fn(async () => ({ plans: [], failures: [] })),
  queryRtdoseInstancesForStudy: vi.fn(async () => []),
  retrieveDicomWebInstance: mocks.retrieve,
}));
vi.mock('../../core/structures/rtstructImport', () => ({ importRtstructArrayBuffer: mocks.importRtstruct }));
vi.mock('../../core/structures/structureDraftStore', () => ({
  loadStructureDraftForSeries: mocks.loadDraft,
  saveStructureDraftForSeries: mocks.saveDraft,
  deleteStructureDraftForSeries: vi.fn(async () => undefined),
}));
vi.mock('../../core/debug/clientDebugLog', () => ({ logClientDebug: vi.fn() }));
vi.mock('../../core/rendering/MPRController', () => ({
  VIEWPORT_IDS: { AXIAL: 'viewport-axial', SAGITTAL: 'viewport-sagittal', CORONAL: 'viewport-coronal' },
}));
vi.mock('../../core/rendering/ViewportManager', () => ({ ViewportManager: { getRenderingEngine: () => undefined } }));

type Key = 'a' | 'b';
const NAME = { a: 'ALPHA', b: 'BRAVO' };

const summary = (key: Key) => ({
  studyInstanceUID: `study-${key}`,
  seriesInstanceUID: `series-${key}`,
  patientName: `${NAME[key]}^PAT`,
  patientId: `MRN-${key}`,
  studyDate: '20260411',
  studyDescription: `Study ${key}`,
  seriesDescription: `CT ${key}`,
  modality: 'CT',
  instanceCount: 2,
});

const loaded = (key: Key): LoadedSeries => ({
  seriesUID: `series-${key}`,
  cornerstoneVolumeId: `volume-${key}`,
  volume: { seriesUID: `series-${key}`, dimensions: [1, 1, 1], spacing: [1, 1, 1], origin: [0, 0, 0], directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1], pixelData: new Float32Array(0), windowCenter: 40, windowWidth: 400 },
  patient: { id: `MRN-${key}`, mrn: `MRN-${key}`, name: { given: '', family: NAME[key] }, dateOfBirth: '', studies: [] },
  study: { studyInstanceUID: `study-${key}`, studyDate: '20260411', series: [] },
  series: { seriesInstanceUID: `series-${key}`, modality: 'CT', instances: [{ sopInstanceUID: `sop-${key}`, instanceNumber: 1, sliceLocation: 0 }] },
});

const rtstruct = (key: Key) => ({
  studyInstanceUID: `study-${key}`,
  seriesInstanceUID: `rtss-series-${key}`,
  sopInstanceUID: `rtss-${key}`,
  seriesDescription: `Set ${key}`,
  structureSetLabel: `Set ${key}`,
  structureSetDate: '20260411',
  structureSetTime: '120000',
  seriesDate: '20260411',
  seriesTime: '120000',
  roiCount: 2,
  referencedSeriesInstanceUIDs: [`series-${key}`],
});

/** Structure ids are ROI numbers, so both patients have the same ones. */
const setOf = (key: Key): StructureSet => ({
  id: `set-${key}`,
  label: `Set ${key}`,
  referencedSeriesUID: `series-${key}`,
  version: 1,
  structures: ['roi-1', 'roi-2'].map((id, index) => ({
    id,
    name: `${NAME[key]}-${index + 1}`,
    type: 'OAR',
    color: [0, 255, 0],
    contours: [],
    isVisible: true,
    isLocked: false,
    volume_cc: 0,
  })),
});

const structures = () => useStructureStore.getState();
const activeSeries = () => useVolumeStore.getState().activeSeriesUID;
const settle = () => act(async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); });

async function renderWorkspace() {
  render(<><DicomRepoPanel /><StructurePanel /></>);
  await waitFor(() => expect(mocks.series).toHaveBeenCalled());
  await settle();
}

async function openPatient(key: Key) {
  act(() => { window.dispatchEvent(new CustomEvent('contourlab:open-patient-selector')); });
  fireEvent.click((await screen.findAllByText(`PAT ${NAME[key]}`)).at(-1)!);
  await settle();
}

function bothLoaded(active: Key) {
  useVolumeStore.setState({ loadedSeries: [loaded('a'), loaded('b')], activeSeriesUID: `series-${active}` });
  useStructureStore.setState({ structureSets: [setOf('a'), setOf('b')], activeStructureSetId: `set-${active}`, activeStructureId: 'roi-1' });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.series.mockResolvedValue([summary('a'), summary('b')]);
  mocks.loadSeries.mockImplementation(async (target: { seriesInstanceUID: string }) => loaded(target.seriesInstanceUID.at(-1) as Key));
  mocks.rtstructs.mockImplementation(async (study: string) => [rtstruct(study.at(-1) as Key)]);
  mocks.retrieve.mockResolvedValue(new ArrayBuffer(0));
  mocks.importRtstruct.mockImplementation(async (_: ArrayBuffer, series: string) => setOf(series.at(-1) as Key));
  mocks.loadDraft.mockResolvedValue(null);
  mocks.saveDraft.mockResolvedValue(undefined);
  useVolumeStore.setState({ loadedSeries: [], activeSeriesUID: null, isLoading: false, loadError: null });
  useStructureStore.setState({ structureSets: [], activeStructureSetId: null, activeStructureId: null, dirtySeriesUIDs: [], repositoryDirtySeriesUIDs: [], structureLoads: [], editRevisions: {} });
  useActivityStore.getState().clearActivities();
  useUIStore.setState({ workflowStage: 'edit', sidePanelTab: 'structures', activeStructureOperationPanel: null });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('opening another patient before the first one has loaded @links:SRS-073', () => {
  it('shows the patient asked for last, whichever loads last @testing:T6', async () => {
    let finishA = () => {};
    mocks.loadSeries.mockImplementation((target: { seriesInstanceUID: string }) =>
      target.seriesInstanceUID === 'series-a'
        ? new Promise((resolve) => { finishA = () => resolve(loaded('a')); })
        : Promise.resolve(loaded('b')));
    await renderWorkspace();
    await openPatient('a');
    await openPatient('b');
    await waitFor(() => expect(activeSeries()).toBe('series-b'));
    await act(async () => finishA());
    await settle();

    expect(activeSeries()).toBe('series-b');
    expect(structures().activeStructureSetId).toBe('set-b');
  });

  it('shows the patient asked for last when the first one was still being looked up @testing:T6', async () => {
    const finishA: Array<() => void> = [];
    mocks.rtstructs.mockImplementation((study: string) =>
      study === 'study-a'
        ? new Promise((resolve) => { finishA.push(() => resolve([rtstruct('a')])); })
        : Promise.resolve([rtstruct('b')]));
    await renderWorkspace();
    await openPatient('a');
    await openPatient('b');
    await waitFor(() => expect(activeSeries()).toBe('series-b'));
    await act(async () => finishA.forEach((finish) => finish()));
    await settle();

    expect(activeSeries()).toBe('series-b');
  });
});

describe('choosing the image set that is already being opened @links:SRS-073', () => {
  // The second click of a double click on the patient lands on the image set listed under the closing browser.
  it.each(['looked up', 'loaded', 'downloaded'])('keeps its structure set while that is being %s @testing:T9', async (stage) => {
    const finish: Array<() => void> = [];
    const hold = <T,>(value: T) => new Promise<T>((resolve) => { finish.push(() => resolve(value)); });
    if (stage === 'looked up') mocks.rtstructs.mockImplementation(() => hold([rtstruct('a')]));
    if (stage === 'loaded') mocks.loadSeries.mockImplementation(() => hold(loaded('a')));
    if (stage === 'downloaded') mocks.retrieve.mockImplementation(() => hold(new ArrayBuffer(0)));
    await renderWorkspace();
    await openPatient('a');
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: /^Image set CT a/ }));
    await settle();
    await act(async () => finish.forEach((done) => done()));
    await settle();

    expect(activeSeries()).toBe('series-a');
    expect(structures().activeStructureSetId).toBe('set-a');
  });

  it('is a new request when another patient was asked for in between @testing:T9', async () => {
    const finish: Array<() => void> = [];
    mocks.rtstructs.mockImplementation((study: string) =>
      new Promise((resolve) => { finish.push(() => resolve([rtstruct(study.at(-1) as Key)])); }));
    await renderWorkspace();
    await openPatient('a');
    await openPatient('b');
    await openPatient('a');
    await act(async () => finish.forEach((done) => done()));
    await settle();

    expect(activeSeries()).toBe('series-a');
    expect(structures().activeStructureSetId).toBe('set-a');
  });
});

describe('going back to a patient with unpushed changes @links:SRS-073', () => {
  it('shows its structure set again @testing:T8', async () => {
    bothLoaded('b');
    useStructureStore.setState({ repositoryDirtySeriesUIDs: ['series-a'] });
    await renderWorkspace();
    await openPatient('a');

    expect(activeSeries()).toBe('series-a');
    expect(structures().activeStructureSetId).toBe('set-a');
  });

  it('selects its first structure, not the one with the id that was selected on the other patient @testing:T8', async () => {
    bothLoaded('b');
    useStructureStore.setState({ activeStructureId: 'roi-2', repositoryDirtySeriesUIDs: ['series-a'] });
    await renderWorkspace();
    await openPatient('a');
    expect(structures()).toMatchObject({ activeStructureSetId: 'set-a', activeStructureId: 'roi-1' });
  });
});

describe('going back to a patient whose images were released @links:SRS-073', () => {
  it('loads its images again and shows its structure set @testing:T10', async () => {
    await renderWorkspace();
    await openPatient('a');
    await openPatient('b');
    act(() => useVolumeStore.getState().removeSeries(['series-a']));
    await openPatient('a');
    expect(mocks.loadSeries).toHaveBeenCalledTimes(3);
    expect(activeSeries()).toBe('series-a');
    expect(structures()).toMatchObject({ activeStructureSetId: 'set-a', activeStructureId: 'roi-1' });
  });

  it('shows the structure set still in the workspace when the repository has none @testing:T10', async () => {
    bothLoaded('b');
    act(() => useVolumeStore.getState().removeSeries(['series-a']));
    mocks.rtstructs.mockResolvedValue([]);
    await renderWorkspace();
    await openPatient('a');
    expect(activeSeries()).toBe('series-a');
    expect(structures().activeStructureSetId).toBe('set-a');
  });
});

describe('a comparison with the workspace @links:SRS-015', () => {
  const compare = async (key: Key) => {
    fireEvent.click(screen.getAllByText(`Set ${key}`)[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Compare with workspace' }));
    await settle();
  };

  it('is not shown on another patient, where its rows would select other structures @testing:T2', async () => {
    bothLoaded('a');
    await renderWorkspace();
    await compare('a');
    expect(screen.getByText('RTSS Compare')).toBeTruthy();
    act(() => useVolumeStore.setState({ activeSeriesUID: 'series-b' }));
    await settle();
    act(() => useVolumeStore.setState({ activeSeriesUID: 'series-a' }));
    await settle();
    expect(screen.queryByText('RTSS Compare')).toBeNull();
  });

  it('is dropped when another patient is shown before it is ready @testing:T2', async () => {
    let finish = () => {};
    bothLoaded('a');
    await renderWorkspace();
    mocks.retrieve.mockImplementation(() => new Promise((resolve) => { finish = () => resolve(new ArrayBuffer(0)); }));
    await compare('a');
    act(() => useVolumeStore.setState({ activeSeriesUID: 'series-b' }));
    await settle();
    await act(async () => finish());
    await settle();
    act(() => useVolumeStore.setState({ activeSeriesUID: 'series-a' }));
    await settle();
    expect(screen.queryByText('RTSS Compare')).toBeNull();
  });
});

describe('the local draft @links:SRS-009', () => {
  const edit = (key: Key, name: string) => act(() => structures().updateStructure(`set-${key}`, 'roi-1', { name }));
  const savedNames = (key: Key) => mocks.saveDraft.mock.calls
    .filter(([series]) => series === `series-${key}`)
    .map(([, sets]) => (sets as StructureSet[]).find((set) => set.id === `set-${key}`)!.structures[0].name);

  it('holds an edit made while an earlier one was being stored @testing:T11', async () => {
    bothLoaded('a');
    await renderWorkspace();
    vi.useFakeTimers();
    let stored = () => {};
    mocks.saveDraft.mockImplementationOnce(() => new Promise<void>((resolve) => { stored = resolve; }));
    edit('a', 'first');
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(savedNames('a')).toEqual(['first']);
    edit('a', 'second');
    await act(async () => { stored(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(savedNames('a').at(-1)).toBe('second');
    expect(structures().dirtySeriesUIDs).toEqual([]);
  });

  it('holds an edit made just before another patient is shown @testing:T11', async () => {
    bothLoaded('a');
    await renderWorkspace();
    vi.useFakeTimers();
    edit('a', 'last');
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    act(() => useVolumeStore.setState({ activeSeriesUID: 'series-b' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(savedNames('a')).toEqual(['last']);
    expect(savedNames('b')).toEqual([]);
  });

  it('is shown when restored, also when it was stored after another patient was shown @testing:T11', async () => {
    mocks.loadDraft.mockImplementation(async (series: string) =>
      series === 'series-a'
        ? { version: 1, exportedAt: '2026-04-12T09:00:00.000Z', activeStructureSetId: null, activeStructureId: null, structureSets: [setOf('a')] }
        : null);
    await renderWorkspace();
    await openPatient('a');
    await waitFor(() => expect(structures().structureSets).toHaveLength(1));
    expect(structures()).toMatchObject({ activeStructureSetId: structures().structureSets[0].id, activeStructureId: 'roi-1' });
  });
});
