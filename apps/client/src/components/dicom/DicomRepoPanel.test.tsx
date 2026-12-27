import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import DicomRepoPanel from './DicomRepoPanel';
import { useVolumeStore, type LoadedSeries } from '../../core/store/volumeStore';
import { useStructureStore } from '../../core/store/structureStore';
import { useActivityStore } from '../../core/store/activityStore';
import { useDoseStore } from '../../core/store/doseStore';
import type { StructureSet } from '@contourlab/shared-types';
import { DicomMetadataStore } from '../../core/dicom/DicomMetadataStore';
import { makeTestGrid } from '../../core/dose/testDoseGrid';
import { makeTestPlanMetadata } from '../../core/dose/testRtplan';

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
  deleteStructureDraftForSeries: vi.fn(async () => undefined),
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
    structureSets: [makeStructureSet()],
    activeStructureSetId: 'ss-1',
    activeStructureId: 'structure-1',
    dirtySeriesUIDs: [],
    repositoryDirtySeriesUIDs: [],
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Compare and Compare previous sit in the selected RTSTRUCT row's inspector (CR-084): select the row, then press the button. */
function chooseFromRowMenu(entry: 'Compare' | 'Compare previous') {
  const row = screen.getByTestId('rtstruct-entry');
  fireEvent.click(row);
  fireEvent.click(screen.getByRole('button', { name: entry === 'Compare' ? 'Compare with workspace' : 'Compare previous version' }));
}

/** The tree selects a row on click; its buttons and the inspector show for the selected row (CR-084). */
function imageSetRow(name: string) {
  return screen.getByRole('treeitem', { name: new RegExp(`^Image set ${name}`) });
}
function expandImageSet(name: string) {
  fireEvent.click(imageSetRow(name));
  fireEvent.keyDown(imageSetRow(name), { key: 'ArrowRight' });
}
function loadImageSet(name: string) {
  fireEvent.click(imageSetRow(name));
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Load image set ${name}`) }));
}

describe('DicomRepoPanel', () => {
  it('queries repository series on mount', async () => {
    render(<DicomRepoPanel />);

    await waitFor(() => expect(mocks.queryDicomWebSeries).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('tree', { name: 'Repository objects' })).toBeTruthy();
    expect(screen.getByText('Chest CT')).toBeTruthy();
    expect(screen.getByText('Axial')).toBeTruthy();
    expect(screen.queryByText('Structure Sets / RTSS')).toBeNull();
  });

  it('refreshes the repository when the parent requests it', async () => {
    const { rerender } = render(<DicomRepoPanel refreshRequestToken={0} />);

    await waitFor(() => expect(mocks.queryDicomWebSeries).toHaveBeenCalledTimes(1));
    rerender(<DicomRepoPanel refreshRequestToken={1} />);

    await waitFor(() => expect(mocks.queryDicomWebSeries).toHaveBeenCalledTimes(2));
  });

  it('loads the newest image set after patient selection when multiple patients exist', async () => {
    const smithLoadedSeries = {
      ...makeLoadedSeries(),
      seriesUID: 'series-2',
      cornerstoneVolumeId: 'volume-2',
      volume: {
        ...makeLoadedSeries().volume,
        seriesUID: 'series-2',
      },
      patient: {
        ...makeLoadedSeries().patient,
        id: 'MRN-2',
        mrn: 'MRN-2',
        name: { given: 'JOHN', family: 'SMITH' },
      },
      study: {
        ...makeLoadedSeries().study,
        studyInstanceUID: 'study-2',
        studyDate: '20260412',
        studyDescription: 'Simulation CT',
      },
      series: {
        ...makeLoadedSeries().series,
        seriesInstanceUID: 'series-2',
        seriesDescription: 'CT SIM',
      },
    };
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
      {
        studyInstanceUID: 'study-2',
        seriesInstanceUID: 'series-2',
        patientName: 'SMITH^JOHN',
        patientId: 'MRN-2',
        studyDate: '20260412',
        studyDescription: 'Simulation CT',
        seriesDescription: 'CT SIM',
        modality: 'CT',
        instanceCount: 96,
      },
    ]);
    mocks.loadSeriesFromDicomWeb.mockResolvedValue(smithLoadedSeries);

    render(<DicomRepoPanel />);

    await screen.findByText('Select a patient to begin.');
    expect(screen.queryByText('Axial')).toBeNull();

    fireEvent.click(screen.getByText('Select Patient'));
    fireEvent.change(screen.getByPlaceholderText('Search patient, MRN, study, series…'), {
      target: { value: 'smith' },
    });
    fireEvent.click(screen.getByText('JOHN SMITH'));

    await waitFor(() => expect(mocks.queryRtstructInstancesForStudy).toHaveBeenCalledWith('study-2'));
    await waitFor(() => expect(mocks.loadSeriesFromDicomWeb).toHaveBeenCalledWith(expect.objectContaining({
      seriesInstanceUID: 'series-2',
    })));
    expect(useVolumeStore.getState().activeSeriesUID).toBe('series-2');
    expect(screen.queryByText('Select Patient')).toBeNull();
    expect(screen.getByText('Simulation CT')).toBeTruthy();
    expect(screen.getByText('CT SIM')).toBeTruthy();
    expect(screen.queryByText('Axial')).toBeNull();
  });

  it('loads the latest matching RTSTRUCT when a patient is selected @links:SRS-033 @testing:T5', async () => {
    const imported = makeStructureSet();
    imported.id = 'ss-auto';
    imported.structures[0].id = 'structure-auto';
    const dicomBuffer = new ArrayBuffer(16);
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'rtss-old-series',
        sopInstanceUID: 'rtss-old',
        seriesDescription: 'RTSTRUCT Old',
        seriesDate: '20260410',
        seriesTime: '090000',
        roiCount: 1,
        referencedSeriesInstanceUIDs: ['series-1'],
      },
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'rtss-new-series',
        sopInstanceUID: 'rtss-new',
        seriesDescription: 'RTSTRUCT Latest',
        seriesDate: '20260412',
        seriesTime: '120000',
        roiCount: 2,
        referencedSeriesInstanceUIDs: ['series-1'],
      },
    ]);
    mocks.retrieveDicomWebInstance.mockResolvedValue(dicomBuffer);
    mocks.importRtstructArrayBuffer.mockResolvedValue(imported);

    render(<DicomRepoPanel />);

    await screen.findByRole('tree', { name: 'Repository objects' });
    act(() => {
      window.dispatchEvent(new CustomEvent('contourlab:open-patient-selector'));
    });

    fireEvent.click(await screen.findByText('JANE DOE'));

    await waitFor(() => expect(mocks.retrieveDicomWebInstance).toHaveBeenCalledWith(expect.objectContaining({
      sopInstanceUID: 'rtss-new',
    })));
    expect(mocks.importRtstructArrayBuffer).toHaveBeenCalledWith(dicomBuffer, 'series-1', expect.any(Number));
    expect(useVolumeStore.getState().activeSeriesUID).toBe('series-1');
    expect(useStructureStore.getState().activeStructureSetId).toBe('ss-auto');
  });

  it.each([
    ['at the same time', '120000'],
    ['at a later recorded time', '130000'],
  ])('loads the version that replaced the other when the older one was saved %s @links:SRS-033 @testing:T6', async (_when, olderTime) => {
    const version = (sopInstanceUID: string, time: string, predecessorSopInstanceUID?: string) => ({
      studyInstanceUID: 'study-1',
      seriesInstanceUID: `series-${sopInstanceUID}`,
      sopInstanceUID,
      seriesDescription: `RTSTRUCT ${sopInstanceUID}`,
      seriesDate: '20260412',
      seriesTime: time,
      structureSetDate: '20260412',
      structureSetTime: time,
      predecessorSopInstanceUID,
      roiCount: 1,
      referencedSeriesInstanceUIDs: ['series-1'],
    });
    // The older version has the higher UID, so neither the time nor the UID points to the newer one.
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([version('9-older', olderTime), version('1-newer', '120000', '9-older')]);
    mocks.retrieveDicomWebInstance.mockResolvedValue(new ArrayBuffer(16));
    mocks.importRtstructArrayBuffer.mockResolvedValue(makeStructureSet());

    render(<DicomRepoPanel />);
    await screen.findByRole('tree', { name: 'Repository objects' });
    act(() => {
      window.dispatchEvent(new CustomEvent('contourlab:open-patient-selector'));
    });
    fireEvent.click(await screen.findByText('JANE DOE'));

    await waitFor(() => expect(mocks.retrieveDicomWebInstance).toHaveBeenCalled());
    expect(mocks.retrieveDicomWebInstance).toHaveBeenCalledWith(expect.objectContaining({ sopInstanceUID: '1-newer' }));
    expect(mocks.retrieveDicomWebInstance).not.toHaveBeenCalledWith(expect.objectContaining({ sopInstanceUID: '9-older' }));
  });

  it('opens patient selection from the patient context command @links:SRS-048 @testing:T1', async () => {
    render(<DicomRepoPanel />);

    await screen.findByRole('tree', { name: 'Repository objects' });
    act(() => {
      window.dispatchEvent(new CustomEvent('contourlab:open-patient-selector'));
    });

    expect(await screen.findByText('Patient browser')).toBeTruthy();
    expect(screen.getByPlaceholderText('Search patient, MRN, study, series…')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /All/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /New/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /In progress/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Awaiting review/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Approved/ })).toBeTruthy();
    expect(screen.getByText('Treatment site')).toBeTruthy();
    expect(screen.getByText('Status')).toBeTruthy();
    expect(screen.getByText('Assignee')).toBeTruthy();
    expect(screen.getByText('Last activity')).toBeTruthy();
  });

  it('opens the Orthanc UI in a new tab when Import DICOM is clicked @links:SRS-049 @testing:T2', async () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    mocks.getOrthancUiUrl.mockReturnValue('http://10.140.115.109:8042/ui/app/index.html');

    render(<DicomRepoPanel />);
    await screen.findByRole('tree', { name: 'Repository objects' });
    act(() => {
      window.dispatchEvent(new CustomEvent('contourlab:open-patient-selector'));
    });
    await screen.findByText('Patient browser');

    fireEvent.click(screen.getByRole('button', { name: /Import DICOM/i }));

    expect(openSpy).toHaveBeenCalledWith(
      'http://10.140.115.109:8042/ui/app/index.html',
      '_blank',
      'noopener,noreferrer',
    );

    openSpy.mockRestore();
  });

  it('refreshes the worklist when the window regains focus @links:SRS-049 @testing:T3', async () => {
    render(<DicomRepoPanel />);
    await screen.findByRole('tree', { name: 'Repository objects' });

    const callsBeforeFocus = mocks.queryDicomWebSeries.mock.calls.length;

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    await waitFor(() => {
      expect(mocks.queryDicomWebSeries.mock.calls.length).toBeGreaterThan(callsBeforeFocus);
    });
  });

  it('closes the patient browser with the close command and Escape @links:SRS-048 @testing:T2', async () => {
    render(<DicomRepoPanel />);

    await screen.findByRole('tree', { name: 'Repository objects' });
    act(() => {
      window.dispatchEvent(new CustomEvent('contourlab:open-patient-selector'));
    });

    expect(await screen.findByText('Patient browser')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close patient browser' }));
    expect(screen.queryByText('Patient browser')).toBeNull();

    act(() => {
      window.dispatchEvent(new CustomEvent('contourlab:open-patient-selector'));
    });
    expect(await screen.findByText('Patient browser')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText('Patient browser')).toBeNull();
  });

  it('closes the patient browser when Escape is pressed as soon as it is shown @links:SYS-011 @testing:T2', async () => {
    render(<DicomRepoPanel />);
    await screen.findByRole('tree', { name: 'Repository objects' });

    // act() runs passive effects before it returns, so the browser is opened outside it. The clock
    // jumps on every reading, so React's scheduler ends its task after the commit, as it does when
    // rendering takes long: effects that wait for a later task have not run when Escape is pressed.
    // A click in an earlier test can stay in window.event, and React would then run them at once too.
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
    vi.stubGlobal('event', undefined);
    let now = performance.now();
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 10));
    try {
      await new Promise<void>((resolve) => {
        const observer = new MutationObserver(() => {
          if (!screen.queryByText('Patient browser')) return;
          observer.disconnect();
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
          resolve();
        });
        observer.observe(document.body, { childList: true, subtree: true });
        window.dispatchEvent(new CustomEvent('contourlab:open-patient-selector'));
      });
      await waitFor(() => expect(screen.queryByText('Patient browser')).toBeNull());
    } finally {
      clock.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('loads a series into the volume store when clicked', async () => {
    mocks.loadSeriesFromDicomWeb.mockResolvedValue(makeLoadedSeries());

    render(<DicomRepoPanel />);

    await screen.findByText('Axial');
    loadImageSet('Axial');

    await waitFor(() => expect(mocks.loadSeriesFromDicomWeb).toHaveBeenCalledTimes(1));
    expect(useVolumeStore.getState().activeSeriesUID).toBe('series-1');
    expect(imageSetRow('Axial').getAttribute('aria-label')).toContain('in workspace');
    expect(imageSetRow('Axial').getAttribute('aria-expanded')).toBe('true');
  });

  it('shows RTSTRUCT rows only under the referenced image set when a study has multiple image sets @links:SRS-047 @testing:T1', async () => {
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
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'series-2',
        patientName: 'DOE^JANE',
        patientId: 'MRN-1',
        studyDate: '20260411',
        studyDescription: 'Chest CT',
        seriesDescription: 'Boost CT',
        modality: 'CT',
        instanceCount: 72,
      },
    ]);
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'rtss-series-1',
        sopInstanceUID: 'rtss-1',
        seriesDescription: 'RTSTRUCT Axial',
        seriesDate: '20260412',
        seriesTime: '090000',
        roiCount: 2,
        referencedSeriesInstanceUIDs: ['series-1'],
      },
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'rtss-series-2',
        sopInstanceUID: 'rtss-2',
        seriesDescription: 'RTSTRUCT Boost',
        seriesDate: '20260412',
        seriesTime: '100000',
        roiCount: 1,
        referencedSeriesInstanceUIDs: ['series-2'],
      },
    ]);

    render(<DicomRepoPanel />);

    await waitFor(() => expect(mocks.queryRtstructInstancesForStudy).toHaveBeenCalledWith('study-1'));

    expandImageSet('Axial');
    expect(await screen.findByText('RTSTRUCT Axial')).toBeTruthy();
    expect(screen.queryByText('RTSTRUCT Boost')).toBeNull();

    expandImageSet('Boost CT');
    expect(await screen.findByText('RTSTRUCT Boost')).toBeTruthy();
  });

  it('lists an RTSTRUCT that references no image set when the study has a single image set @links:SRS-047 @testing:T1', async () => {
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'rtss-series-1',
        sopInstanceUID: 'rtss-1',
        seriesDescription: 'RTSTRUCT Unreferenced',
        seriesDate: '20260412',
        seriesTime: '090000',
        roiCount: 2,
        referencedSeriesInstanceUIDs: [],
      },
    ]);

    render(<DicomRepoPanel />);

    await waitFor(() => expect(mocks.queryRtstructInstancesForStudy).toHaveBeenCalledWith('study-1'));
    expandImageSet('Axial');

    expect(await screen.findByText('RTSTRUCT Unreferenced')).toBeTruthy();
  });

  it('does not list an RTSTRUCT that references no image set when the study has several @links:SRS-047 @testing:T1', async () => {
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
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'series-2',
        patientName: 'DOE^JANE',
        patientId: 'MRN-1',
        studyDate: '20260411',
        studyDescription: 'Chest CT',
        seriesDescription: 'Boost CT',
        modality: 'CT',
        instanceCount: 72,
      },
    ]);
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'rtss-series-1',
        sopInstanceUID: 'rtss-1',
        seriesDescription: 'RTSTRUCT Unreferenced',
        seriesDate: '20260412',
        seriesTime: '090000',
        roiCount: 2,
        referencedSeriesInstanceUIDs: [],
      },
    ]);

    render(<DicomRepoPanel />);

    await waitFor(() => expect(mocks.queryRtstructInstancesForStudy).toHaveBeenCalledWith('study-1'));
    expandImageSet('Axial');
    expandImageSet('Boost CT');

    await screen.findAllByTestId('image-set-entry');
    expect(imageSetRow('Axial').getAttribute('aria-expanded')).toBe('true');
    expect(imageSetRow('Boost CT').getAttribute('aria-expanded')).toBe('true');
    expect(screen.queryByText('RTSTRUCT Unreferenced')).toBeNull();
  });

  it('shows the timestamp, short SOP identifier and ROI count of an RTSTRUCT row @links:SRS-047 @testing:T2', async () => {
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'rtss-series-1',
        sopInstanceUID: '1.2.840.99.4217',
        seriesDescription: 'RTSTRUCT Axial',
        seriesDate: '20260412',
        seriesTime: '093015',
        roiCount: 5,
        referencedSeriesInstanceUIDs: ['series-1'],
      },
    ]);

    render(<DicomRepoPanel />);

    await waitFor(() => expect(mocks.queryRtstructInstancesForStudy).toHaveBeenCalledWith('study-1'));
    expandImageSet('Axial');

    fireEvent.click(await screen.findByTestId('rtstruct-entry'));
    const details = screen.getByTestId('repo-inspector').textContent ?? '';
    expect(details).toContain('2026-04-12 09:30');
    expect(details).toContain('…4217');
    expect(details).toContain('5');
    expect(screen.queryByText('No plans yet')).toBeNull();
  });

  it('does not mark a loaded repository RTSTRUCT as waiting to be pushed @links:SRS-047 @testing:T4', async () => {
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'rtss-series-1',
        sopInstanceUID: 'rtss-1',
        seriesDescription: 'RTSTRUCT Axial',
        seriesDate: '20260412',
        seriesTime: '090000',
        roiCount: 2,
        referencedSeriesInstanceUIDs: ['series-1'],
      },
    ]);
    mocks.retrieveDicomWebInstance.mockResolvedValue(new ArrayBuffer(8));

    render(<DicomRepoPanel />);

    await waitFor(() => expect(mocks.queryRtstructInstancesForStudy).toHaveBeenCalledWith('study-1'));
    expandImageSet('Axial');
    fireEvent.doubleClick((await screen.findByText('RTSTRUCT Axial')).closest('[role="treeitem"]')!);

    await waitFor(() => expect(mocks.importRtstructArrayBuffer).toHaveBeenCalled());
    expect(useStructureStore.getState().repositoryDirtySeriesUIDs).not.toContain('series-1');
  });

  describe('a structure set with content that cannot be shown @links:SRS-074', () => {
    async function load(change: (structure: StructureSet['structures'][number]) => void) {
      useActivityStore.setState({ activities: [] });
      const set = makeStructureSet();
      change(set.structures[0]);
      mocks.importRtstructArrayBuffer.mockResolvedValue(set);
      mocks.queryRtstructInstancesForStudy.mockResolvedValue([{
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'rtss-series-1',
        sopInstanceUID: 'rtss-1',
        seriesDescription: 'RTSTRUCT Axial',
        seriesDate: '20260412',
        seriesTime: '090000',
        referencedSeriesInstanceUIDs: ['series-1'],
      }]);
      mocks.retrieveDicomWebInstance.mockResolvedValue(new ArrayBuffer(8));
      render(<DicomRepoPanel />);
      await waitFor(() => expect(mocks.queryRtstructInstancesForStudy).toHaveBeenCalledWith('study-1'));
      expandImageSet('Axial');
      fireEvent.doubleClick((await screen.findByText('RTSTRUCT Axial')).closest('[role="treeitem"]')!);
      await waitFor(() => expect(useStructureStore.getState().structureSets.some((s) => s.source?.sopInstanceUID === 'rtss-1')).toBe(true));
      return useActivityStore.getState().activities.map((item) => `${item.title}: ${item.message}`);
    }

    it('names the structures it belongs to @testing:T6', async () => {
      const notices = await load((structure) => {
        structure.otherContours = [{ geometricType: 'POINT', points: [1, 2, 3], referencedSOPInstanceUID: '' }];
      });
      expect(notices).toContainEqual(expect.stringMatching(/not shown in the views.*PTV \(1 point\)/i));
    });

    it('says what could not be read @testing:T7', async () => {
      const notices = await load((structure) => { structure.unreadableContours = 2; });
      expect(notices).toContainEqual(expect.stringMatching(/could not be read.*PTV \(2\)/i));
    });

    it('says nothing when there are only outlines @testing:T6', async () => {
      const notices = await load(() => {});
      expect(notices.filter((notice) => /not shown|could not be read/i.test(notice))).toEqual([]);
    });
  });

  it('keeps the active image set when unsynced changes are not confirmed', async () => {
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
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'series-2',
        patientName: 'DOE^JANE',
        patientId: 'MRN-1',
        studyDate: '20260411',
        studyDescription: 'Chest CT',
        seriesDescription: 'Boost CT',
        modality: 'CT',
        instanceCount: 72,
      },
    ]);
    useVolumeStore.setState({
      loadedSeries: [makeLoadedSeries()],
      activeSeriesUID: 'series-1',
      isLoading: false,
      loadError: null,
    });
    useStructureStore.getState().markSeriesDirty('series-1');
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);

    render(<DicomRepoPanel />);

    await screen.findByText('Boost CT');
    loadImageSet('Boost CT');

    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('local changes'));
    expect(mocks.loadSeriesFromDicomWeb).not.toHaveBeenCalled();
    expect(useVolumeStore.getState().activeSeriesUID).toBe('series-1');
    expect(screen.queryByText('Boost CT ACTIVE')).toBeNull();
  });

  it('keeps push changes out of the repository navigator @links:SRS-010', async () => {
    useVolumeStore.setState({
      loadedSeries: [makeLoadedSeries()],
      activeSeriesUID: 'series-1',
      isLoading: false,
      loadError: null,
    });

    render(<DicomRepoPanel />);

    await waitFor(() => expect(mocks.queryDicomWebSeries).toHaveBeenCalledTimes(1));

    expect(screen.queryByRole('button', { name: 'Push Changes' })).toBeNull();
  });

  it('loads RTSTRUCT structure sets from a double-clicked repository row @links:SRS-033 @testing:T5', async () => {
    const imported = makeStructureSet();
    imported.id = 'ss-imported';
    imported.structures[0].id = 'structure-imported';
    imported.structures[0].name = 'Brainstem';
    const dicomBuffer = new ArrayBuffer(8);
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'rtss-series-2',
        sopInstanceUID: 'rtss-2',
        seriesDescription: 'RTSTRUCT Latest Thorax CT',
        seriesDate: '20260412',
        seriesTime: '120000',
        roiCount: 3,
        referencedSeriesInstanceUIDs: ['series-1'],
      },
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'rtss-series-1',
        sopInstanceUID: 'rtss-1',
        seriesDescription: 'RTSTRUCT Thorax CT',
        seriesDate: '20260411',
        seriesTime: '120000',
        roiCount: 2,
        referencedSeriesInstanceUIDs: ['series-1'],
      },
    ]);
    mocks.retrieveDicomWebInstance.mockResolvedValue(dicomBuffer);
    mocks.importRtstructArrayBuffer.mockResolvedValue(imported);

    render(<DicomRepoPanel />);

    await waitFor(() => expect(mocks.queryRtstructInstancesForStudy).toHaveBeenCalledWith('study-1'));
    expect(imageSetRow('Axial').getAttribute('aria-expanded')).toBe('false');
    expandImageSet('Axial');
    await screen.findByText('RTSTRUCT Thorax CT');
    expect(screen.queryByText('LATEST')).toBeNull();
    expect(screen.queryByText('1 versions')).toBeNull();
    fireEvent.click(screen.getByText('RTSTRUCT Latest Thorax CT').closest('[role="treeitem"]')!);
    expect(screen.getByTestId('repo-inspector').textContent).toContain('3');
    expect(screen.getByText('RTSTRUCT Thorax CT')).toBeTruthy();

    expect(screen.queryByRole('button', { name: 'Load' })).toBeNull();
    fireEvent.doubleClick(screen.getByText('RTSTRUCT Thorax CT').closest('[role="treeitem"]')!);

    await waitFor(() => expect(mocks.loadSeriesFromDicomWeb).toHaveBeenCalledTimes(1));
    expect(useVolumeStore.getState().activeSeriesUID).toBe('series-1');
    await waitFor(() => expect(mocks.retrieveDicomWebInstance).toHaveBeenCalledWith(expect.objectContaining({
      sopInstanceUID: 'rtss-1',
    })));
    expect(mocks.importRtstructArrayBuffer).toHaveBeenCalledWith(dicomBuffer, 'series-1', expect.any(Number));
    expect(useStructureStore.getState().activeStructureSetId).toBe('ss-imported');
    expect(useStructureStore.getState().activeStructureId).toBe('structure-imported');
    expect(useStructureStore.getState().structureSets).toHaveLength(1);
    expect(useStructureStore.getState().structureSets[0].id).toBe('ss-imported');
    expect(useStructureStore.getState().structureSets[0].source).toEqual(expect.objectContaining({
      type: 'rtstruct',
      label: 'RTSTRUCT Thorax CT',
      sopInstanceUID: 'rtss-1',
      studyInstanceUID: 'study-1',
      seriesInstanceUID: 'rtss-series-1',
    }));
    expect(useStructureStore.getState().dirtySeriesUIDs).not.toContain('series-1');
    expect(useStructureStore.getState().repositoryDirtySeriesUIDs).not.toContain('series-1');
    await waitFor(() => expect(screen.getByText('RTSTRUCT Thorax CT').closest('[role="treeitem"]')!.getAttribute('aria-label')).toContain('in workspace'));
    expect(imageSetRow('Axial').getAttribute('aria-label')).toContain('in workspace');
  });

  it('groups RTSTRUCT predecessor versions under the latest structure set entry @links:SRS-033 @testing:T4', async () => {
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'rtss-series-2',
        sopClassUID: '1.2.840.10008.5.1.4.1.1.481.3',
        sopInstanceUID: 'rtss-2',
        seriesDescription: 'RTSTRUCT Latest Thorax CT',
        seriesDate: '20260412',
        seriesTime: '120000',
        structureSetLabel: 'RTSS',
        structureSetName: 'RTSTRUCT Latest Thorax CT',
        structureSetDescription: '',
        structureSetDate: '20260412',
        structureSetTime: '120000',
        predecessorSopClassUID: '1.2.840.10008.5.1.4.1.1.481.3',
        predecessorSopInstanceUID: 'rtss-1',
        roiCount: 3,
        referencedSeriesInstanceUIDs: ['series-1'],
      },
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'rtss-series-1',
        sopClassUID: '1.2.840.10008.5.1.4.1.1.481.3',
        sopInstanceUID: 'rtss-1',
        seriesDescription: 'RTSTRUCT Thorax CT',
        seriesDate: '20260411',
        seriesTime: '120000',
        structureSetLabel: 'RTSS',
        structureSetName: 'RTSTRUCT Thorax CT',
        structureSetDescription: '',
        structureSetDate: '20260411',
        structureSetTime: '120000',
        roiCount: 2,
        referencedSeriesInstanceUIDs: ['series-1'],
      },
    ]);

    render(<DicomRepoPanel />);

    await waitFor(() => expect(mocks.queryRtstructInstancesForStudy).toHaveBeenCalledWith('study-1'));
    expandImageSet('Axial');

    expect(await screen.findByText('RTSTRUCT Latest Thorax CT')).toBeTruthy();
    expect(screen.getByText('2 versions')).toBeTruthy();
    expect(screen.queryByText('RTSTRUCT Thorax CT')).toBeNull();
  });

  it('marks the repository RTSTRUCT active when the active structure set matches the RTSTRUCT SOP @links:SRS-033 @testing:T4', async () => {
    useVolumeStore.setState({
      loadedSeries: [makeLoadedSeries()],
      activeSeriesUID: 'series-1',
      isLoading: false,
      loadError: null,
    });
    useStructureStore.setState({
      structureSets: [{
        ...makeStructureSet(),
        source: {
          type: 'rtstruct',
          label: 'RTSTRUCT Thorax CT',
          sopInstanceUID: 'current-query-sop',
          studyInstanceUID: 'study-1',
          seriesInstanceUID: 'rtss-series-1',
          importedAt: '2026-04-19T00:00:00.000Z',
        },
      }],
      activeStructureSetId: 'ss-1',
      activeStructureId: 'structure-1',
      dirtySeriesUIDs: [],
      repositoryDirtySeriesUIDs: [],
    });
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'rtss-series-1',
        sopInstanceUID: 'current-query-sop',
        seriesDescription: 'RTSTRUCT Thorax CT',
        seriesDate: '20260411',
        seriesTime: '120000',
        roiCount: 2,
        referencedSeriesInstanceUIDs: ['series-1'],
      },
    ]);

    render(<DicomRepoPanel />);

    await screen.findByText('RTSTRUCT Thorax CT');

    expect(screen.getByTestId('rtstruct-entry').getAttribute('aria-label')).toContain('in workspace');
    expect(imageSetRow('Axial').getAttribute('aria-label')).toContain('in workspace');
  });

  it('compares a repository RTSTRUCT with the active workspace structure set without loading it @links:SRS-015', async () => {
    const repositoryRtstruct = makeStructureSet();
    repositoryRtstruct.id = 'repo-ss';
    repositoryRtstruct.label = 'Repository Set';
    repositoryRtstruct.structures[0].volume_cc = 0.4;
    repositoryRtstruct.structures[0].contours = [{
      referencedSOPInstanceUID: 'sop-0',
      slicePosition: 0,
      points: new Float32Array([0, 0, 0, 6, 0, 0, 6, 6, 0, 0, 6, 0]),
      isClosed: true,
    }];
    repositoryRtstruct.structures.push({
      id: 'old-oar',
      name: 'Old_OAR',
      type: 'OAR',
      color: [255, 0, 0],
      contours: [],
      isVisible: true,
      isLocked: false,
      volume_cc: 5,
    });
    useVolumeStore.setState({
      loadedSeries: [makeLoadedSeries()],
      activeSeriesUID: 'series-1',
      isLoading: false,
      loadError: null,
    });
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'rtss-series-1',
        sopInstanceUID: 'rtss-1',
        seriesDescription: 'RTSTRUCT Baseline',
        seriesDate: '20260411',
        seriesTime: '120000',
        roiCount: 2,
        referencedSeriesInstanceUIDs: ['series-1'],
      },
    ]);
    const dicomBuffer = new ArrayBuffer(12);
    mocks.retrieveDicomWebInstance.mockResolvedValue(dicomBuffer);
    mocks.importRtstructArrayBuffer.mockResolvedValue(repositoryRtstruct);

    render(<DicomRepoPanel />);

    expect(await screen.findByText('RTSTRUCT Baseline')).toBeTruthy();
    chooseFromRowMenu('Compare');

    await waitFor(() => expect(mocks.retrieveDicomWebInstance).toHaveBeenCalledWith(expect.objectContaining({
      sopInstanceUID: 'rtss-1',
    })));
    expect(mocks.importRtstructArrayBuffer).toHaveBeenCalledWith(dicomBuffer, 'series-1');
    expect(screen.getByText('RTSS Compare')).toBeTruthy();
    expect(screen.getByText('RTSTRUCT Baseline vs active workspace')).toBeTruthy();
    expect(screen.getByText('+0 / -1 / Δ1')).toBeTruthy();
    expect(useStructureStore.getState().activeStructureSetId).toBe('ss-1');
    fireEvent.click(screen.getByRole('button', { name: /PTV changed/i }));
    expect(useStructureStore.getState().activeStructureId).toBe('structure-1');
    expect(mocks.scroll).toHaveBeenCalledWith(1);
    expect(mocks.renderViewport).toHaveBeenCalled();
  });

  it('keeps the active RTSTRUCT when unsynced changes are not confirmed', async () => {
    useVolumeStore.setState({
      loadedSeries: [makeLoadedSeries()],
      activeSeriesUID: 'series-1',
      isLoading: false,
      loadError: null,
    });
    useStructureStore.getState().markSeriesDirty('series-1');
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([
      {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: 'rtss-series-1',
        sopInstanceUID: 'rtss-1',
        seriesDescription: 'RTSTRUCT Thorax CT',
        seriesDate: '20260411',
        seriesTime: '120000',
        roiCount: 2,
        referencedSeriesInstanceUIDs: ['series-1'],
      },
    ]);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);

    render(<DicomRepoPanel />);

    await screen.findByText('RTSTRUCT Thorax CT');
    fireEvent.doubleClick(screen.getByText('RTSTRUCT Thorax CT').closest('[role="treeitem"]')!);

    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('local changes'));
    expect(mocks.retrieveDicomWebInstance).not.toHaveBeenCalled();
    expect(mocks.importRtstructArrayBuffer).not.toHaveBeenCalled();
    expect(useStructureStore.getState().activeStructureSetId).toBe('ss-1');
    expect(screen.getByTestId('rtstruct-entry').getAttribute('aria-label')).not.toContain('in workspace');
    expect(screen.queryByRole('button', { name: 'Load' })).toBeNull();
  });

  describe('Compare previous', () => {
    function instance(sop: string, predecessor?: string, time = '120000') {
      return {
        studyInstanceUID: 'study-1',
        seriesInstanceUID: `rtss-series-${sop}`,
        sopInstanceUID: sop,
        seriesDescription: sop === 'rtss-2' ? 'RTSTRUCT Latest' : 'RTSTRUCT Earlier',
        seriesDate: '20260411',
        seriesTime: time,
        structureSetDate: '20260411',
        structureSetTime: time,
        predecessorSopInstanceUID: predecessor,
        roiCount: 1,
        referencedSeriesInstanceUIDs: ['series-1'],
      };
    }

    function setStructure(volume: number, name = 'PTV'): StructureSet {
      const set = makeStructureSet();
      set.structures[0].name = name;
      // A square on the slice at z = 10, which stands for 10 mm.
      const side = 10 * Math.sqrt(volume);
      set.structures[0].contours[0].points = new Float32Array([0, 0, 10, side, 0, 10, side, side, 10, 0, side, 10]);
      return set;
    }

    async function renderPanel(instances: ReturnType<typeof instance>[]) {
      useVolumeStore.setState({
        loadedSeries: [makeLoadedSeries()],
        activeSeriesUID: 'series-1',
        isLoading: false,
        loadError: null,
      });
      mocks.queryRtstructInstancesForStudy.mockResolvedValue(instances);
      mocks.retrieveDicomWebInstance.mockResolvedValue(new ArrayBuffer(12));
      render(<DicomRepoPanel />);
      await screen.findByText(instances.find((entry) => entry.sopInstanceUID === 'rtss-2')?.seriesDescription ?? 'RTSTRUCT Earlier');
    }

    it('shows what changed between a version and its predecessor, @links:CRS-007 @links:SYS-020 @links:SRS-043 @testing:T1', async () => {
      await renderPanel([instance('rtss-1', undefined, '100000'), instance('rtss-2', 'rtss-1')]);
      mocks.importRtstructArrayBuffer
        .mockResolvedValueOnce(setStructure(1))
        .mockResolvedValueOnce(setStructure(3));

      chooseFromRowMenu('Compare previous');

      expect(await screen.findByText('RTSTRUCT Latest vs previous version')).toBeTruthy();
      expect(mocks.retrieveDicomWebInstance).toHaveBeenCalledWith(expect.objectContaining({ sopInstanceUID: 'rtss-1' }));
      expect(mocks.retrieveDicomWebInstance).toHaveBeenCalledWith(expect.objectContaining({ sopInstanceUID: 'rtss-2' }));
      expect(screen.getByText('+0 / -0 / Δ1')).toBeTruthy();
      expect(screen.getByText(/Δvol 2\.0 cc/)).toBeTruthy();
    });

    it('names a moved structure and how far it moved @links:SRS-043 @testing:T7', async () => {
      await renderPanel([instance('rtss-1', undefined, '100000'), instance('rtss-2', 'rtss-1')]);
      const moved = setStructure(1);
      moved.structures[0].contours[0].points = new Float32Array([25, 0, 10, 35, 0, 10, 35, 10, 10, 25, 10, 10]);
      mocks.importRtstructArrayBuffer.mockResolvedValueOnce(setStructure(1)).mockResolvedValueOnce(moved);

      chooseFromRowMenu('Compare previous');

      const row = await screen.findByRole('button', { name: /PTV changed/i });
      expect(row.textContent).toContain('Δvol 0.0 cc');
      expect(row.textContent).toContain('outline 25.0 mm');
    });

    it('names the limits when nothing differs @links:SRS-015 @testing:T4', async () => {
      await renderPanel([instance('rtss-1', undefined, '100000'), instance('rtss-2', 'rtss-1')]);
      mocks.importRtstructArrayBuffer.mockResolvedValueOnce(setStructure(1)).mockResolvedValueOnce(setStructure(1));

      chooseFromRowMenu('Compare previous');

      expect(await screen.findByText('No ROI differs by more than 0.1 mm or 0.1 cc.')).toBeTruthy();
    });

    it('shows the volume difference as unknown when the image set is not loaded @links:SRS-015 @testing:T7', async () => {
      await renderPanel([instance('rtss-1', undefined, '100000'), instance('rtss-2', 'rtss-1')]);
      act(() => useVolumeStore.setState({ loadedSeries: [] }));
      mocks.importRtstructArrayBuffer.mockResolvedValueOnce(setStructure(1)).mockResolvedValueOnce(setStructure(3));

      chooseFromRowMenu('Compare previous');

      const row = await screen.findByRole('button', { name: /PTV changed/i });
      expect(row.textContent).toContain('Δvol unknown');
    });

    it('compares when no structure set is active @links:SRS-043 @testing:T5', async () => {
      useStructureStore.setState({
        structureSets: [],
        activeStructureSetId: null,
        activeStructureId: null,
        dirtySeriesUIDs: [],
        repositoryDirtySeriesUIDs: [],
      });
      await renderPanel([instance('rtss-1', undefined, '100000'), instance('rtss-2', 'rtss-1')]);
      mocks.importRtstructArrayBuffer
        .mockResolvedValueOnce(setStructure(1))
        .mockResolvedValueOnce(setStructure(3));

      chooseFromRowMenu('Compare previous');

      expect(await screen.findByText('RTSTRUCT Latest vs previous version')).toBeTruthy();
      expect(useStructureStore.getState().structureSets).toHaveLength(0);
    });

    it('leaves the active structure set alone and keeps summary rows inert @links:SYS-020 @links:SRS-043 @testing:T4', async () => {
      useStructureStore.setState({
        structureSets: [makeStructureSet()],
        activeStructureSetId: 'ss-1',
        activeStructureId: null,
        dirtySeriesUIDs: [],
        repositoryDirtySeriesUIDs: [],
      });
      await renderPanel([instance('rtss-1', undefined, '100000'), instance('rtss-2', 'rtss-1')]);
      mocks.importRtstructArrayBuffer
        .mockResolvedValueOnce(setStructure(1))
        .mockResolvedValueOnce(setStructure(3));
      const before = useStructureStore.getState().structureSets;

      chooseFromRowMenu('Compare previous');
      const row = await screen.findByRole('button', { name: /PTV changed/i });
      fireEvent.click(row);

      expect((row as HTMLButtonElement).disabled).toBe(true);
      expect(useStructureStore.getState().structureSets).toBe(before);
      expect(useStructureStore.getState().activeStructureId).toBeNull();
    });

    it('says why a version with no predecessor cannot be compared @links:SYS-020 @links:SRS-043 @testing:T2', async () => {
      await renderPanel([instance('rtss-2')]);

      chooseFromRowMenu('Compare previous');

      expect(await screen.findByText('RTSTRUCT Latest has no previous version.')).toBeTruthy();
      expect(mocks.retrieveDicomWebInstance).not.toHaveBeenCalled();
      expect(screen.queryByText('RTSS Compare')).toBeNull();
    });

    it('says when the predecessor was not returned by the repository @links:SYS-020 @links:SRS-043 @testing:T3', async () => {
      await renderPanel([instance('rtss-2', 'rtss-gone')]);

      chooseFromRowMenu('Compare previous');

      expect(await screen.findByText('The previous version is unavailable in the repository.')).toBeTruthy();
      expect(mocks.retrieveDicomWebInstance).not.toHaveBeenCalled();
      expect(screen.queryByText('RTSS Compare')).toBeNull();
    });

    it('clears an earlier summary and shows the error when retrieval fails @links:SRS-043 @testing:T6', async () => {
      await renderPanel([instance('rtss-1', undefined, '100000'), instance('rtss-2', 'rtss-1')]);
      mocks.importRtstructArrayBuffer
        .mockResolvedValueOnce(setStructure(1))
        .mockResolvedValueOnce(setStructure(3));
      chooseFromRowMenu('Compare previous');
      await screen.findByText('RTSTRUCT Latest vs previous version');

      mocks.retrieveDicomWebInstance.mockRejectedValue(new Error('repository offline'));
      chooseFromRowMenu('Compare previous');

      expect(await screen.findByText('repository offline')).toBeTruthy();
      expect(screen.queryByText('RTSTRUCT Latest vs previous version')).toBeNull();
    });
  });
});

describe('DicomRepoPanel RT Plans', () => {
  function activateImageSet() {
    useVolumeStore.setState({
      loadedSeries: [makeLoadedSeries()],
      activeSeriesUID: 'series-1',
      isLoading: false,
      loadError: null,
    });
  }

  const plan = (sop: string, label: string, name: string, approvalStatus: string) => ({
    studyInstanceUID: 'study-1',
    seriesInstanceUID: `plan-series-${sop}`,
    sopInstanceUID: sop,
    label,
    name,
    approvalStatus,
    frameOfReferenceUID: '',
  });

  it('lists the RT Plans of the study under the active image set with label, name and approval status @links:SRS-070 @testing:T1', async () => {
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([]);
    mocks.queryRtplanInstancesForStudy.mockResolvedValue({
      plans: [plan('plan-a', '01_ADPEL', 'DPEL', 'UNAPPROVED'), plan('plan-b', '02_BOOST', 'Boost', 'APPROVED')],
      failures: [],
    });
    activateImageSet();
    render(<DicomRepoPanel />);
    await waitFor(() => expect(screen.getAllByTestId('rtplan-entry')).toHaveLength(2));
    expect(mocks.queryRtplanInstancesForStudy).toHaveBeenCalledWith('study-1');
    const [first, second] = screen.getAllByTestId('rtplan-entry').map((entry) => entry.textContent ?? '');
    expect(first).toContain('01_ADPEL');
    expect(first).toContain('DPEL');
    expect(first).toContain('Unapproved');
    expect(second).toContain('02_BOOST');
    expect(second).toContain('Approved');
  });

  it('lists each RT Plan of the study before any dose is loaded, and says when there is none @links:SYS-027 @testing:T6', async () => {
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([]);
    mocks.queryRtplanInstancesForStudy.mockResolvedValue({ plans: [plan('plan-a', '01_ADPEL', 'DPEL', 'UNAPPROVED')], failures: [] });
    activateImageSet();
    expect(useDoseStore.getState().first).toBeNull();
    const { unmount } = render(<DicomRepoPanel />);
    await waitFor(() => expect(screen.getAllByTestId('rtplan-entry')).toHaveLength(1));
    const text = screen.getByTestId('rtplan-entry').textContent ?? '';
    expect(text).toContain('01_ADPEL');
    expect(text).toContain('DPEL');
    expect(text).toContain('Unapproved');
    unmount();

    mocks.queryRtplanInstancesForStudy.mockResolvedValue({ plans: [], failures: [] });
    render(<DicomRepoPanel />);
    expect(await screen.findByText(/^No (structure set, )?RT Plan( or RT Dose)? for this study\.$/)).toBeTruthy();
  });

  it('says when the study has no RT Plan @links:SRS-070 @testing:T2', async () => {
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([]);
    activateImageSet();
    render(<DicomRepoPanel />);
    expect(await screen.findByText(/^No (structure set, )?RT Plan( or RT Dose)? for this study\.$/)).toBeTruthy();
  });

  it('leaves the loaded dose, the loaded plan and the active structure set as they were @links:SRS-070 @testing:T3', async () => {
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([]);
    mocks.queryRtplanInstancesForStudy.mockResolvedValue({ plans: [plan('plan-a', '01_ADPEL', 'DPEL', 'APPROVED')], failures: [] });
    activateImageSet();
    const doseBefore = useDoseStore.getState();
    const structuresBefore = useStructureStore.getState().activeStructureSetId;
    render(<DicomRepoPanel />);
    await waitFor(() => expect(screen.getAllByTestId('rtplan-entry')).toHaveLength(1));
    expect(useDoseStore.getState().first).toBe(doseBefore.first);
    expect(useDoseStore.getState().plan).toBe(doseBefore.plan);
    expect(useStructureStore.getState().activeStructureSetId).toBe(structuresBefore);
  });

  it('lists a plan that cannot be read with the reason and still lists the others @links:SRS-070 @testing:T4', async () => {
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([]);
    mocks.queryRtplanInstancesForStudy.mockResolvedValue({
      plans: [plan('plan-a', '01_ADPEL', 'DPEL', 'APPROVED')],
      failures: [{ seriesInstanceUID: 'plan-series-bad', error: 'metadata request failed (500)' }],
    });
    activateImageSet();
    render(<DicomRepoPanel />);
    await waitFor(() => expect(screen.getAllByTestId('rtplan-entry')).toHaveLength(1));
    fireEvent.click(screen.getByTestId('rtplan-failure'));
    expect(screen.getByTestId('repo-inspector').textContent).toContain('metadata request failed (500)');
  });
});

describe('DicomRepoPanel RT Plan and RT Dose rows (CR-084)', () => {
  function activateImageSet() {
    useVolumeStore.setState({ loadedSeries: [makeLoadedSeries()], activeSeriesUID: 'series-1', isLoading: false, loadError: null });
  }
  const planInst = (sop: string, label: string, frame = '') => ({
    studyInstanceUID: 'study-1', seriesInstanceUID: `plan-series-${sop}`, sopInstanceUID: sop, label, name: 'DPEL', approvalStatus: 'UNAPPROVED', frameOfReferenceUID: frame,
  });
  const doseInst = (sop: string, description: string, planSop: string, extra: Record<string, string> = {}) => ({
    studyInstanceUID: 'study-1', seriesInstanceUID: `dose-series-${sop}`, sopInstanceUID: sop, description, date: '20261201', time: '',
    doseType: 'PHYSICAL', summationType: 'PLAN', frameOfReferenceUID: '', referencedPlanSopInstanceUID: planSop, ...extra,
  });
  const row = (testId: string, index = 0) => screen.getAllByTestId(testId)[index];

  beforeEach(() => {
    mocks.queryRtstructInstancesForStudy.mockResolvedValue([]);
    mocks.retrieveDicomWebInstance.mockResolvedValue(new ArrayBuffer(8));
    vi.spyOn(DicomMetadataStore, 'getFirstImageMetadataForSeries').mockReturnValue({ frameOfReferenceUID: '1.2.3.for' } as never);
    useDoseStore.getState().clear();
    useDoseStore.getState().unloadPlan();
    activateImageSet();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    act(() => { useDoseStore.getState().clear(); useDoseStore.getState().unloadPlan(); });
  });

  it('@links:SRS-059 @testing:T1 lists each dose with its name and date, marks another frame of reference, and shows type and summation for the selected dose', async () => {
    vi.spyOn(DicomMetadataStore, 'getFirstImageMetadataForSeries').mockReturnValue({ frameOfReferenceUID: '1.2.3.for' } as never);
    mocks.queryRtdoseInstancesForStudy.mockResolvedValue([
      doseInst('plan', 'Plan dose', '', { frameOfReferenceUID: '1.2.3.for' }),
      doseInst('other', 'Old CT dose', '', { summationType: 'BEAM', frameOfReferenceUID: '9.9.9' }),
    ]);
    render(<DicomRepoPanel />);
    await waitFor(() => expect(screen.getAllByTestId('rtdose-entry')).toHaveLength(2));
    expect(row('rtdose-entry', 0).textContent).toContain('Plan dose');
    expect(row('rtdose-entry', 0).textContent).toContain('2026-12-01');
    expect(row('rtdose-entry', 1).textContent).toContain('Other frame');
    fireEvent.click(row('rtdose-entry', 1));
    const details = screen.getByTestId('repo-inspector').textContent ?? '';
    expect(details).toContain('PHYSICAL');
    expect(details).toContain('BEAM');
    expect(details).toContain('Differs from the image set');
  });

  it('@links:SRS-059 @testing:T6 puts a dose under the plan it names, and names a dose without a description by its type', async () => {
    mocks.queryRtplanInstancesForStudy.mockResolvedValue({ plans: [planInst('plan-a', '01_ADPEL')], failures: [] });
    mocks.queryRtdoseInstancesForStudy.mockResolvedValue([
      doseInst('d1', '1.2.840.113619.2.1', 'plan-a'),
      doseInst('d2', 'Other plan dose', 'plan-missing'),
    ]);
    render(<DicomRepoPanel />);
    await waitFor(() => expect(screen.getAllByTestId('rtdose-entry')).toHaveLength(2));
    const [named, orphan] = screen.getAllByTestId('rtdose-entry');
    expect(named.getAttribute('aria-level')).toBe('3');
    expect(named.getAttribute('aria-label')).toContain('plan 01_ADPEL');
    expect(named.textContent).toContain('Physical · plan sum');
    expect(orphan.getAttribute('aria-level')).toBe('2');
    expect(orphan.getAttribute('aria-label')).not.toContain(', plan ');
  });

  it('loads the chosen dose with its row button and marks it loaded', async () => {
    mocks.queryRtdoseInstancesForStudy.mockResolvedValue([doseInst('plan', 'Plan dose', '')]);
    mocks.importRtdoseArrayBuffer.mockResolvedValue({ ok: true, grid: makeTestGrid({ sopInstanceUID: 'plan' }) });
    render(<DicomRepoPanel />);
    fireEvent.click(await screen.findByTestId('rtdose-entry'));
    fireEvent.click(screen.getByRole('button', { name: 'Load dose Plan dose' }));
    await waitFor(() => expect(useDoseStore.getState().first?.sopInstanceUID).toBe('plan'));
    expect(row('rtdose-entry').textContent).toContain('Loaded');
    expect(row('rtdose-entry').getAttribute('aria-label')).toContain('loaded');
  });

  it('@links:SRS-067 @testing:T1 offers a second dose only once a first dose is loaded, never for the first itself', async () => {
    mocks.queryRtdoseInstancesForStudy.mockResolvedValue([doseInst('plan', 'Plan dose', ''), doseInst('other', 'Old CT dose', '')]);
    render(<DicomRepoPanel />);
    await waitFor(() => expect(screen.getAllByTestId('rtdose-entry')).toHaveLength(2));
    fireEvent.click(row('rtdose-entry', 1));
    expect(screen.queryByRole('button', { name: /as second dose/ })).toBeNull();
    act(() => useDoseStore.getState().setGrid(makeTestGrid({ sopInstanceUID: 'plan' })));
    expect(screen.queryByRole('button', { name: 'Use dose Plan dose as second dose' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Use dose Old CT dose as second dose' }));
    await waitFor(() => expect(mocks.retrieveDicomWebInstance).toHaveBeenCalledWith(expect.objectContaining({ sopInstanceUID: 'other' })));
  });

  it('@links:SRS-071 @testing:T1 loads a listed plan on its own with Load plan and marks it shown', async () => {
    mocks.queryRtplanInstancesForStudy.mockResolvedValue({ plans: [planInst('plan-a', '01_ADPEL')], failures: [] });
    mocks.findRtplanMetadata.mockResolvedValue(makeTestPlanMetadata({ sopInstanceUID: 'plan-a' }));
    render(<DicomRepoPanel />);
    fireEvent.click(await screen.findByTestId('rtplan-entry'));
    fireEvent.click(screen.getByRole('button', { name: 'Load plan 01_ADPEL' }));
    await waitFor(() => expect(row('rtplan-entry').textContent).toContain('Shown'));
    expect(mocks.findRtplanMetadata).toHaveBeenCalledWith('study-1', 'plan-a');
    expect(useDoseStore.getState().first).toBeNull();
    expect(useDoseStore.getState().planAlone).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Unload plan' }));
    expect(useDoseStore.getState().plan).toBeNull();
    expect(row('rtplan-entry').textContent).not.toContain('Shown');
  });

  it('@links:SRS-071 @testing:T4 withholds Load plan for a plan of another frame of reference, and says why a plan could not be read', async () => {
    vi.spyOn(DicomMetadataStore, 'getFirstImageMetadataForSeries').mockReturnValue({ frameOfReferenceUID: '1.2.3.for' } as never);
    mocks.queryRtplanInstancesForStudy.mockResolvedValue({
      plans: [planInst('plan-a', '01_ADPEL', '9.9.9'), planInst('plan-b', '02_BOOST', '1.2.3.for')],
      failures: [],
    });
    mocks.findRtplanMetadata.mockRejectedValue(new Error('Failed to query RT Plan metadata (500)'));
    render(<DicomRepoPanel />);
    await waitFor(() => expect(screen.getAllByTestId('rtplan-entry')).toHaveLength(2));
    expect(row('rtplan-entry', 0).textContent).toContain('Other frame');
    fireEvent.click(row('rtplan-entry', 0));
    expect((screen.getByRole('button', { name: 'Load plan 01_ADPEL' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(row('rtplan-entry', 1));
    fireEvent.click(screen.getByRole('button', { name: 'Load plan 02_BOOST' }));
    await waitFor(() => expect(screen.getByTestId('repo-inspector').textContent).toContain('The RT Plan could not be read: Failed to query RT Plan metadata (500)'));
    fireEvent.click(row('rtplan-entry', 0));
    expect(row('rtplan-entry', 1).textContent).toContain('Not shown');
  });

  it('@links:SYS-027 @testing:T7 shows a plan of the study loaded without a dose, and refuses one that cannot be read, with the reason', async () => {
    mocks.queryRtplanInstancesForStudy.mockResolvedValue({ plans: [planInst('plan-a', '01_ADPEL'), planInst('plan-b', '02_BOOST')], failures: [] });
    mocks.findRtplanMetadata.mockImplementation(async (_study: string, sop: string) => {
      if (sop === 'plan-b') throw new Error('Failed to query RT Plan metadata (500)');
      return makeTestPlanMetadata({ sopInstanceUID: sop });
    });
    render(<DicomRepoPanel />);
    await waitFor(() => expect(screen.getAllByTestId('rtplan-entry')).toHaveLength(2));
    fireEvent.click(row('rtplan-entry', 0));
    fireEvent.click(screen.getByRole('button', { name: 'Load plan 01_ADPEL' }));
    await waitFor(() => expect(row('rtplan-entry', 0).textContent).toContain('Shown'));
    fireEvent.click(row('rtplan-entry', 1));
    fireEvent.click(screen.getByRole('button', { name: 'Load plan 02_BOOST' }));
    await waitFor(() => expect(screen.getByTestId('repo-inspector').textContent).toContain('The RT Plan could not be read'));
  });

  it('@links:SRS-071 @testing:T3 loads the plan and then its dose with Load plan + dose, and keeps the plan', async () => {
    mocks.queryRtplanInstancesForStudy.mockResolvedValue({ plans: [planInst('plan-a', '01_ADPEL')], failures: [] });
    mocks.queryRtdoseInstancesForStudy.mockResolvedValue([doseInst('d1', 'Plan dose', 'plan-a')]);
    mocks.findRtplanMetadata.mockResolvedValue(makeTestPlanMetadata({ sopInstanceUID: 'plan-a' }));
    mocks.importRtdoseArrayBuffer.mockResolvedValue({ ok: true, grid: makeTestGrid({ sopInstanceUID: 'd1', referencedPlanSopInstanceUID: 'plan-a' }) });
    render(<DicomRepoPanel />);
    fireEvent.click(await screen.findByTestId('rtplan-entry'));
    fireEvent.click(screen.getByRole('button', { name: 'Load plan 01_ADPEL and its dose' }));
    await waitFor(() => expect(useDoseStore.getState().first?.sopInstanceUID).toBe('d1'));
    await waitFor(() => expect(row('rtplan-entry').textContent).toContain('Shown'));
    expect(useDoseStore.getState().plan?.status).toBe('loaded');
  });

  it('moves with the arrow keys, loads with Enter and clears the selection with Escape', async () => {
    mocks.queryRtplanInstancesForStudy.mockResolvedValue({ plans: [planInst('plan-a', '01_ADPEL')], failures: [] });
    mocks.findRtplanMetadata.mockResolvedValue(makeTestPlanMetadata({ sopInstanceUID: 'plan-a' }));
    render(<DicomRepoPanel />);
    await screen.findByTestId('rtplan-entry');
    const tree = screen.getByRole('tree', { name: 'Repository objects' });
    fireEvent.click(imageSetRow('Axial'));
    fireEvent.keyDown(imageSetRow('Axial'), { key: 'ArrowDown' });
    expect(row('rtplan-entry').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('repo-inspector')).toBeTruthy();
    fireEvent.keyDown(row('rtplan-entry'), { key: 'Enter' });
    await waitFor(() => expect(mocks.findRtplanMetadata).toHaveBeenCalledWith('study-1', 'plan-a'));
    fireEvent.keyDown(row('rtplan-entry'), { key: 'Home' });
    expect(imageSetRow('Axial').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(imageSetRow('Axial'), { key: 'Escape' });
    expect(screen.queryByTestId('repo-inspector')).toBeNull();
    expect(tree).toBeTruthy();
  });

  it('says so in one line when a study holds no structure set, plan or dose', async () => {
    render(<DicomRepoPanel />);
    expect(await screen.findByText('No structure set, RT Plan or RT Dose for this study.')).toBeTruthy();
  });
});
