import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DicomRepoPanel from './DicomRepoPanel';
import StructurePanel from '../structures/StructurePanel';
import ToolRail from '../viewer/ToolRail';
import Toolbar from '../viewer/Toolbar';
import { UndoRedoManager } from '../../core/contouring/UndoRedoManager';
import { createStructureForSeries } from '../../core/structures/createStructureForSeries';
import { useActivityStore } from '../../core/store/activityStore';
import { useUIStore } from '../../core/store/uiStore';
import { useVolumeStore, type LoadedSeries } from '../../core/store/volumeStore';
import { useStructureStore } from '../../core/store/structureStore';
import type { StructureSet } from '@contourlab/shared-types';

const mocks = vi.hoisted(() => ({
  queryDicomWebSeries: vi.fn(),
  getOrthancUiUrl: vi.fn(() => 'http://localhost:8042/ui/app/index.html'),
  loadSeriesFromDicomWeb: vi.fn(),
  uploadDicomBlobToRepository: vi.fn(),
  queryRtstructInstancesForStudy: vi.fn(),
  queryRtplanInstancesForStudy: vi.fn(),
  queryRtdoseInstancesForStudy: vi.fn(),
  findRtplanMetadata: vi.fn(),
  importRtdoseArrayBuffer: vi.fn(),
  retrieveDicomWebInstance: vi.fn(),
  exportRtstructObject: vi.fn(),
  importRtstructArrayBuffer: vi.fn(),
  loadStructureDraftForSeries: vi.fn(),
  saveStructureDraftForSeries: vi.fn(),
  deleteStructureDraftForSeries: vi.fn(),
  scroll: vi.fn(),
  renderViewport: vi.fn(),
  getViewport: vi.fn(() => ({
    getCamera: () => ({ focalPoint: [0, 0, 0] as [number, number, number] }),
    scroll: vi.fn(),
    render: vi.fn(),
  })),
}));

vi.mock('../../core/dicom/dicomWebClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../core/dicom/dicomWebClient')>()),
  queryDicomWebSeries: mocks.queryDicomWebSeries,
  getOrthancUiUrl: mocks.getOrthancUiUrl,
  loadSeriesFromDicomWeb: mocks.loadSeriesFromDicomWeb,
  uploadDicomBlobToRepository: mocks.uploadDicomBlobToRepository,
  queryRtstructInstancesForStudy: mocks.queryRtstructInstancesForStudy,
  queryRtplanInstancesForStudy: mocks.queryRtplanInstancesForStudy,
  queryRtdoseInstancesForStudy: mocks.queryRtdoseInstancesForStudy,
  findRtplanMetadata: mocks.findRtplanMetadata,
  retrieveDicomWebInstance: mocks.retrieveDicomWebInstance,
}));

vi.mock('../../core/dose/rtdoseImport', () => ({ importRtdoseArrayBuffer: mocks.importRtdoseArrayBuffer }));

vi.mock('../../core/structures/rtstructExport', () => ({
  exportRtstructObject: mocks.exportRtstructObject,
}));

vi.mock('../../core/structures/rtstructImport', () => ({
  importRtstructArrayBuffer: mocks.importRtstructArrayBuffer,
}));

vi.mock('../../core/structures/structureDraftStore', () => ({
  loadStructureDraftForSeries: mocks.loadStructureDraftForSeries,
  saveStructureDraftForSeries: mocks.saveStructureDraftForSeries,
  deleteStructureDraftForSeries: mocks.deleteStructureDraftForSeries,
}));

vi.mock('../../core/debug/clientDebugLog', () => ({
  logClientDebug: vi.fn(),
}));

vi.mock('../../core/rendering/MPRController', () => ({
  VIEWPORT_IDS: {
    AXIAL: 'viewport-axial',
    SAGITTAL: 'viewport-sagittal',
    CORONAL: 'viewport-coronal',
  },
}));

vi.mock('../../core/rendering/ViewportManager', () => ({
  ViewportManager: {
    getRenderingEngine: vi.fn(() => ({
      getViewport: mocks.getViewport,
    })),
  },
}));

function makeLoadedSeries(): LoadedSeries {
  return {
    seriesUID: 'series-1',
    cornerstoneVolumeId: 'volume-1',
    volume: {
      seriesUID: 'series-1',
      dimensions: [1, 1, 1],
      spacing: [1, 1, 1],
      origin: [0, 0, 0],
      directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      pixelData: new Float32Array(0),
      windowCenter: 40,
      windowWidth: 400,
    },
    patient: {
      id: 'patient-1',
      mrn: 'MRN-1',
      name: { given: 'Jane', family: 'Doe' },
      dateOfBirth: '',
      studies: [],
    },
    study: {
      studyInstanceUID: 'study-1',
      studyDate: '20260411',
      studyDescription: 'Chest CT',
      series: [],
    },
    series: {
      seriesInstanceUID: 'series-1',
      seriesDescription: 'Axial',
      modality: 'CT',
      instances: [
        { sopInstanceUID: 'sop-0', instanceNumber: 1, sliceLocation: 0 },
        { sopInstanceUID: 'sop-10', instanceNumber: 2, sliceLocation: 10 },
      ],
    },
  };
}

function makeStructureSet(): StructureSet {
  return {
    id: 'ss-1',
    label: 'Test Set',
    referencedSeriesUID: 'series-1',
    version: 1,
    structures: [
      {
        id: 'structure-1',
        name: 'PTV',
        type: 'PTV',
        color: [0, 0, 255],
        contours: [{
          referencedSOPInstanceUID: 'sop-10',
          slicePosition: 10,
          points: new Float32Array([0, 0, 10, 10, 0, 10, 10, 10, 10, 0, 10, 10]),
          isClosed: true,
        }],
        isVisible: true,
        isLocked: false,
        volume_cc: 1.2,
      },
    ],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.queryRtplanInstancesForStudy.mockResolvedValue({ plans: [], failures: [] });
  mocks.queryRtdoseInstancesForStudy.mockResolvedValue([]);
  mocks.getViewport.mockReturnValue({
    getCamera: () => ({ focalPoint: [0, 0, 0] as [number, number, number] }),
    scroll: mocks.scroll,
    render: mocks.renderViewport,
  });
  mocks.queryDicomWebSeries.mockResolvedValue([
    {
      studyInstanceUID: 'study-1',
      seriesInstanceUID: 'series-1',
      patientName: 'DOE^JANE',
      patientId: 'MRN-1',
      studyDate: '20260411',
      studyDescription: 'Chest CT',
      seriesDescription: 'Axial',
      modality: 'CT',
      instanceCount: 128,
    },
  ]);
  mocks.getOrthancUiUrl.mockReturnValue('http://localhost:8042/ui/app/index.html');
  mocks.loadSeriesFromDicomWeb.mockResolvedValue(makeLoadedSeries());
  mocks.uploadDicomBlobToRepository.mockResolvedValue(undefined);
  mocks.queryRtstructInstancesForStudy.mockResolvedValue([]);
  mocks.retrieveDicomWebInstance.mockResolvedValue(new ArrayBuffer(0));
  mocks.exportRtstructObject.mockResolvedValue({
    blob: new Blob(['dicom'], { type: 'application/dicom' }),
    identifiers: {
      studyInstanceUID: 'study-1',
      seriesInstanceUID: 'new-rtss-series',
        sopInstanceUID: 'new-rtss-sop',
        seriesDescription: 'RTSTRUCT Axial',
        seriesDate: '20260412',
        seriesTime: '101112',
        roiCount: 1,
      },
    });
  mocks.importRtstructArrayBuffer.mockResolvedValue(makeStructureSet());
  mocks.loadStructureDraftForSeries.mockResolvedValue(null);

  useVolumeStore.setState({
    loadedSeries: [],
    activeSeriesUID: null,
    isLoading: false,
    loadError: null,
  });
  useStructureStore.setState({
    structureSets: [],
    activeStructureSetId: null,
    activeStructureId: null,
    dirtySeriesUIDs: [],
    repositoryDirtySeriesUIDs: [],
    structureLoads: [],
  });
  mocks.saveStructureDraftForSeries.mockResolvedValue(undefined);
  mocks.deleteStructureDraftForSeries.mockResolvedValue(undefined);
  mocks.queryRtstructInstancesForStudy.mockResolvedValue([rtstruct()]);
  UndoRedoManager.clear();
  useActivityStore.getState().clearActivities();
  useUIStore.setState({ workflowStage: 'edit', sidePanelTab: 'structures', leftSidebarOpen: false, activeStructureOperationPanel: null });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const SOP = 'rtss-1';

/** An RTSTRUCT of the repository, saved on 2026-04-11 at 12:00 UTC. */
function rtstruct() {
  return {
    studyInstanceUID: 'study-1',
    seriesInstanceUID: 'rtss-series-1',
    sopInstanceUID: SOP,
    seriesDescription: 'Repository set',
    structureSetLabel: 'Repository set',
    structureSetDate: '20260411',
    structureSetTime: '120000',
    seriesDate: '20260411',
    seriesTime: '120000',
    roiCount: 1,
    referencedSeriesInstanceUIDs: ['series-1'],
  };
}

function draft(exportedAt: string) {
  const set = makeStructureSet();
  return {
    version: 1,
    exportedAt,
    activeStructureSetId: 'ss-draft',
    activeStructureId: 'draft-structure',
    structureSets: [{ ...set, id: 'ss-draft', structures: [{ ...set.structures[0], id: 'draft-structure', name: 'FromDraft' }] }],
  };
}
const NEWER = '2026-04-12T09:00:00.000Z';
const OLDER = '2026-04-10T09:00:00.000Z';

/** Holds the RTSTRUCT download open until the test ends it. */
function holdDownload() {
  let resolve!: (buffer: ArrayBuffer) => void;
  let reject!: (error: Error) => void;
  mocks.retrieveDicomWebInstance.mockImplementation(
    () => new Promise<ArrayBuffer>((res, rej) => { resolve = res; reject = rej; })
  );
  return {
    finish: () => act(async () => { resolve(new ArrayBuffer(0)); await Promise.resolve(); }),
    fail: () => act(async () => { reject(new Error('connection lost')); await Promise.resolve(); }),
  };
}

const store = () => useStructureStore.getState();
const names = () => store().structureSets.flatMap((set) => set.structures.map((structure) => structure.name));
const activityTitles = () => useActivityStore.getState().activities.map((activity) => activity.title);
const isLoading = () => screen.queryByText('Loading structure set from the repository…') !== null;

function renderWorkspace() {
  render(
    <MemoryRouter>
      <Toolbar />
      <ToolRail />
      <DicomRepoPanel />
      <StructurePanel />
    </MemoryRouter>
  );
}

async function openPatient() {
  await waitFor(() => expect(mocks.queryDicomWebSeries).toHaveBeenCalled());
  act(() => { window.dispatchEvent(new CustomEvent('contourlab:open-patient-selector')); });
  await waitFor(() => expect(screen.getAllByText('JANE DOE').length).toBeGreaterThan(0));
  fireEvent.click(screen.getAllByText('JANE DOE').at(-1)!);
}

async function openPatientAndWaitForDownload() {
  renderWorkspace();
  await openPatient();
  await waitFor(() => expect(mocks.retrieveDicomWebInstance).toHaveBeenCalled());
}

describe('while a structure set is being loaded from the repository @links:SRS-073', () => {
  it('says so, offers no way to add, draw, undo or push, and offers them again afterwards @testing:T1', async () => {
    const download = holdDownload();
    await openPatientAndWaitForDownload();

    expect(screen.getByText('Loading structure set from the repository…').getAttribute('role')).toBe('status');
    expect(screen.queryByRole('button', { name: '+ OAR' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Freehand (F)' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Clear slice' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Pan (P)' }) as HTMLButtonElement).disabled).toBe(false);
    act(() => store().markSeriesDirty('series-1'));
    expect((screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement).disabled).toBe(true);
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    await download.finish();
    await waitFor(() => expect(isLoading()).toBe(false));
    expect(names()).toEqual(['PTV']);
    expect((screen.getByRole('button', { name: 'Freehand (F)' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('refuses to create structures, to run edits and to undo or redo @testing:T1', async () => {
    const execute = vi.fn();
    const undo = vi.fn();
    useVolumeStore.setState({ loadedSeries: [makeLoadedSeries()], activeSeriesUID: 'series-1' });
    UndoRedoManager.push({ description: 'before', execute, undo });
    const load = store().beginStructureLoad('series-1', 'repository');

    expect(createStructureForSeries('series-1', 'Cord', 'OAR')).toMatchObject({ ok: false });
    expect(UndoRedoManager.push({ description: 'during', execute, undo })).toBe(false);
    expect(UndoRedoManager.undo()).toMatchObject({ applied: false });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(undo).not.toHaveBeenCalled();

    store().endStructureLoad(load);
    expect(UndoRedoManager.undo()).toEqual({ applied: true });
  });

  it('does not lock another image set @testing:T1', () => {
    useVolumeStore.setState({ activeSeriesUID: 'series-2' });
    store().beginStructureLoad('series-1', 'repository');
    expect(createStructureForSeries('series-2', 'Cord', 'OAR')).toMatchObject({ ok: true });
  });

  it.each([
    { answer: false, kept: ['Mine'], title: 'keeps structures changed since the load began when the user declines' },
    { answer: true, kept: ['PTV'], title: 'replaces structures changed since the load began when the user agrees' },
  ])('$title @testing:T2', async ({ answer, kept }) => {
    const download = holdDownload();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(answer);
    await openPatientAndWaitForDownload();

    // Past the lock on purpose: the question must not depend on it.
    const mine = makeStructureSet();
    act(() => store().addStructureSet({ ...mine, id: 'ss-mine', structures: [{ ...mine.structures[0], name: 'Mine' }] }));
    await download.finish();

    await waitFor(() => expect(store().structureLoads).toEqual([]));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0]).toContain('have not been pushed');
    expect(names()).toEqual(kept);
    expect(store().repositoryDirtySeriesUIDs).toEqual(answer ? [] : ['series-1']);
  });

  it('reports a failed download and leaves the workspace editable @testing:T3', async () => {
    const download = holdDownload();
    await openPatientAndWaitForDownload();
    await download.fail();

    await waitFor(() => expect(isLoading()).toBe(false));
    expect(activityTitles()).toContain('Structure set not loaded');
    expect(names()).toEqual([]);
    expect(screen.getByRole('button', { name: '+ OAR' })).toBeTruthy();
    expect(createStructureForSeries('series-1', 'Cord', 'OAR')).toMatchObject({ ok: true });
  });

  it('closes the selector when the image set appears, and leaves it open when the user opens it after that @testing:T4', async () => {
    useUIStore.setState({ leftSidebarOpen: true });
    const download = holdDownload();
    await openPatientAndWaitForDownload();
    expect(useUIStore.getState().leftSidebarOpen).toBe(false);

    act(() => useUIStore.getState().setLeftSidebarOpen(true));
    await download.finish();
    await waitFor(() => expect(names()).toEqual(['PTV']));
    expect(useUIStore.getState().leftSidebarOpen).toBe(true);
  });
});

describe('a structure set whose ROI numbers do not tell the structures apart @links:SRS-075', () => {
  it('is not loaded, the user is told why, and the structures in the workspace stay @testing:T4', async () => {
    const { importRtstructDataset } = await vi.importActual<typeof import('../../core/structures/rtstructImport')>(
      '../../core/structures/rtstructImport'
    );
    mocks.importRtstructArrayBuffer.mockImplementation(async () => importRtstructDataset({
      StructureSetROISequence: [{ ROINumber: 1, ROIName: 'Tumour' }, { ROINumber: 1, ROIName: 'Heart' }],
    }, 'series-1'));
    const confirm = vi.spyOn(window, 'confirm');
    const download = holdDownload();
    await openPatientAndWaitForDownload();
    const mine = makeStructureSet();
    act(() => store().addStructureSet({ ...mine, id: 'ss-mine', structures: [{ ...mine.structures[0], name: 'Mine' }] }));

    await download.finish();

    await waitFor(() => expect(isLoading()).toBe(false));
    const activity = useActivityStore.getState().activities.find((item) => item.title === 'Structure set not loaded');
    expect(activity?.message).toContain('The structures "Tumour" and "Heart" have the same ROI number 1.');
    expect(names()).toEqual(['Mine']);
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe('local draft against the repository @links:SRS-009', () => {
  it('restores the draft when a patient is opened, does not load the repository set, and shows it as not pushed @testing:T8 @testing:T9', async () => {
    mocks.loadStructureDraftForSeries.mockResolvedValue(draft(NEWER));
    const confirm = vi.spyOn(window, 'confirm');
    renderWorkspace();
    await openPatient();

    await waitFor(() => expect(names()).toEqual(['FromDraft']));
    await waitFor(() => expect(store().structureLoads).toEqual([]));
    expect(confirm).not.toHaveBeenCalled();
    expect(mocks.retrieveDicomWebInstance).not.toHaveBeenCalled();
    expect(activityTitles()).toContain('Local draft restored');
    expect(store().activeStructureSetId).toBe(store().structureSets[0].id);
    expect(store().repositoryDirtySeriesUIDs).toEqual(['series-1']);
    expect(screen.getByText('Unsynced')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it.each([
    { answer: false, shown: ['PTV'] },
    { answer: true, shown: ['FromDraft'] },
  ])('asks once when the repository is newer (restore: $answer) @testing:T8', async ({ answer, shown }) => {
    mocks.loadStructureDraftForSeries.mockResolvedValue(draft(OLDER));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(answer);
    renderWorkspace();
    await openPatient();

    await waitFor(() => expect(names()).toEqual(shown));
    await waitFor(() => expect(store().structureLoads).toEqual([]));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0]).toContain('would replace the newer work');
    expect(mocks.deleteStructureDraftForSeries).not.toHaveBeenCalled();
  });

  it('loads the repository set and says so when the draft cannot be read @testing:T8', async () => {
    mocks.loadStructureDraftForSeries.mockRejectedValue(new Error('storage blocked'));
    renderWorkspace();
    await openPatient();

    await waitFor(() => expect(names()).toEqual(['PTV']));
    expect(activityTitles()).toContain('Local draft not read');
    expect(mocks.deleteStructureDraftForSeries).not.toHaveBeenCalled();
  });

  it('keeps the unpushed changes in the workspace when the same patient is opened again @testing:T8', async () => {
    const set = makeStructureSet();
    useVolumeStore.setState({ loadedSeries: [makeLoadedSeries()], activeSeriesUID: 'series-1' });
    useStructureStore.setState({
      structureSets: [{ ...set, structures: [{ ...set.structures[0], name: 'Mine' }] }],
      activeStructureSetId: 'ss-1',
      repositoryDirtySeriesUIDs: ['series-1'],
    });
    renderWorkspace();
    await openPatient();

    await waitFor(() => expect(activityTitles()).toContain('Local changes kept'));
    expect(names()).toEqual(['Mine']);
    expect(mocks.retrieveDicomWebInstance).not.toHaveBeenCalled();
  });

  it('stores no draft of a repository set that was not edited @testing:T10', async () => {
    renderWorkspace();
    await openPatient();
    await waitFor(() => expect(names()).toEqual(['PTV']));

    // Longer than the auto-save delay (600 ms).
    await act(() => new Promise<void>((resolve) => { setTimeout(resolve, 800); }));
    expect(mocks.saveStructureDraftForSeries).not.toHaveBeenCalled();
    expect(screen.getByText('Synced')).toBeTruthy();
  });

  it('asks about the draft when a structure set is chosen while the structure panel is still looking for it @testing:T8', async () => {
    useVolumeStore.setState({ loadedSeries: [makeLoadedSeries()], activeSeriesUID: 'series-1' });
    mocks.loadStructureDraftForSeries.mockReturnValueOnce(new Promise(() => undefined)).mockResolvedValue(draft(NEWER));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderWorkspace();
    expect(screen.getByText('Looking for a local draft…')).toBeTruthy();
    fireEvent.doubleClick(await screen.findByTestId('rtstruct-entry'));

    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0]).toContain('instead of the draft');
    expect(names()).toEqual([]);
  });

  it.each([
    { answer: false, shown: [] },
    { answer: true, shown: ['PTV'] },
  ])('asks before a chosen structure set is loaded instead of the draft (load: $answer) @testing:T8', async ({ answer, shown }) => {
    mocks.loadStructureDraftForSeries.mockResolvedValue(draft(NEWER));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(answer);
    renderWorkspace();
    const image = await screen.findByRole('treeitem', { name: /^Image set Axial/ });
    fireEvent.click(image);
    fireEvent.keyDown(image, { key: 'ArrowRight' });
    fireEvent.doubleClick(await screen.findByTestId('rtstruct-entry'));

    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0]).toContain('instead of the draft');
    await waitFor(() => expect(store().structureLoads).toEqual([]));
    expect(names()).toEqual(shown);
  });
});
