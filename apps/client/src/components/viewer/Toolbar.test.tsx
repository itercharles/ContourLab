import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Toolbar from './Toolbar';
import ToolRail from './ToolRail';
import { UndoRedoManager } from '../../core/contouring/UndoRedoManager';
import { addUserActivity, useActivityStore } from '../../core/store/activityStore';
import { useStructureStore } from '../../core/store/structureStore';
import { useDoseStore } from '../../core/store/doseStore';
import { useUIStore } from '../../core/store/uiStore';
import { useVolumeStore, type LoadedSeries } from '../../core/store/volumeStore';
import type { StructureSet } from '@contourlab/shared-types';
import { formatPatientName } from '../../core/dicom/patientUtils';

const mocks = vi.hoisted(() => ({
  scroll: vi.fn(),
  renderViewport: vi.fn(),
  getViewport: vi.fn(() => ({
    getCamera: () => ({ focalPoint: [0, 0, 10] as [number, number, number] }),
    scroll: vi.fn(),
    render: vi.fn(),
  })),
  setActiveTool: vi.fn(),
  clearPrimaryTool: vi.fn(),
  enableCrosshairs: vi.fn(),
  disableCrosshairs: vi.fn(),
  setWindowLevel: vi.fn(),
  exportRtstructObject: vi.fn(),
  uploadDicomBlobToRepository: vi.fn(),
}));

vi.mock('../../core/rendering/MPRController', () => ({
  VIEWPORT_IDS: {
    AXIAL: 'viewport-axial',
    SAGITTAL: 'viewport-sagittal',
    CORONAL: 'viewport-coronal',
  },
  MPRController: {
    setActiveTool: mocks.setActiveTool,
    clearPrimaryTool: mocks.clearPrimaryTool,
    enableCrosshairs: mocks.enableCrosshairs,
    disableCrosshairs: mocks.disableCrosshairs,
  },
}));

vi.mock('../../core/rendering/ViewportManager', () => ({
  ViewportManager: {
    getRenderingEngine: vi.fn(() => ({
      getViewport: mocks.getViewport,
    })),
    setWindowLevel: mocks.setWindowLevel,
  },
}));

vi.mock('../../core/debug/clientDebugLog', () => ({
  logClientDebug: vi.fn(),
}));

vi.mock('../../core/structures/rtstructExport', () => ({
  exportRtstructObject: mocks.exportRtstructObject,
}));

vi.mock('../../core/dicom/dicomWebClient', () => ({
  uploadDicomBlobToRepository: mocks.uploadDicomBlobToRepository,
  getDicomWebBaseUrl: () => 'http://repo.test/dicom-web',
}));

function makeLoadedSeries(): LoadedSeries {
  return {
    seriesUID: 'series-1',
    cornerstoneVolumeId: 'volume-1',
    volume: {
      seriesUID: 'series-1',
      dimensions: [1, 1, 2],
      spacing: [1, 1, 1],
      origin: [0, 0, 0],
      directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      pixelData: new Float32Array(0),
      windowCenter: 40,
      windowWidth: 400,
    },
    patient: {
      id: 'patient-1',
      mrn: '123',
      name: { given: 'Ada', family: 'Lovelace' },
      dateOfBirth: '1815-12-10',
      studies: [],
    },
    study: {
      studyInstanceUID: 'study-1',
      studyDate: '2026-04-11',
      series: [],
    },
    series: {
      seriesInstanceUID: 'series-1',
      seriesDescription: 'Thorax CT',
      modality: 'CT',
      instances: [
        { sopInstanceUID: 'sop-1', instanceNumber: 1, sliceLocation: 10 },
        { sopInstanceUID: 'sop-2', instanceNumber: 2, sliceLocation: 20 },
      ],
    },
  };
}

function makeStructureSet(isLocked = false): StructureSet {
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
        contours: [
          {
            referencedSOPInstanceUID: 'sop-1',
            slicePosition: 10,
            points: new Float32Array([0, 0, 10, 1, 0, 10, 1, 1, 10]),
            isClosed: true,
          },
          {
            referencedSOPInstanceUID: 'sop-2',
            slicePosition: 20,
            points: new Float32Array([0, 0, 20, 1, 0, 20, 1, 1, 20]),
            isClosed: true,
          },
        ],
        isVisible: true,
        isLocked,
        volume_cc: 1.2,
      },
    ],
  };
}

function renderToolbar() {
  return render(
    <MemoryRouter>
      <Toolbar />
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  UndoRedoManager.clear();
  useActivityStore.getState().clearActivities();
  mocks.getViewport.mockReturnValue({
    getCamera: () => ({ focalPoint: [0, 0, 10] as [number, number, number] }),
    scroll: mocks.scroll,
    render: mocks.renderViewport,
  });
  mocks.exportRtstructObject.mockResolvedValue({
    blob: new Blob(['dicom'], { type: 'application/dicom' }),
    identifiers: {
      studyInstanceUID: 'study-1',
      seriesInstanceUID: 'rtss-series-new',
      sopInstanceUID: 'rtss-sop-new',
      seriesDescription: 'RTSTRUCT Thorax CT Edited',
      seriesDate: '20260418',
      seriesTime: '071500',
      roiCount: 1,
    },
  });
  mocks.uploadDicomBlobToRepository.mockResolvedValue(undefined);
  useUIStore.setState({
    activeTool: 'windowLevel',
    activeStructureOperationPanel: null,
    windowLevelPreset: 'softTissue',
    brushSizeMm: 10,
    rightSidebarOpen: true,
    leftSidebarOpen: false,
    crosshairsEnabled: true,
    activeViewport: null,
    workflowStage: 'edit',
    sidePanelTab: 'structures',
    theme: 'dark',
  });
  useVolumeStore.setState({
    loadedSeries: [makeLoadedSeries()],
    activeSeriesUID: 'series-1',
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

describe('Toolbar contour operations', () => {
  it('renders the Contour Studio brand and workflow stepper in the title bar', () => {
    renderToolbar();

    expect(screen.getByText('Contour Studio')).toBeTruthy();
    expect(screen.getByRole('tab', { name: '01 Edit' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: '02 QA' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: '03 Plan' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /Auto-segment/ })).toBeNull();
    expect(screen.queryByRole('tab', { name: /Approve/ })).toBeNull();
    expect(screen.queryByTitle('Window/Level Preset')).toBeNull();
    expect(screen.queryByRole('button', { name: /Window \/ Level/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Crosshair/ })).toBeNull();
    expect(screen.queryByText('New contour')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete Slice' })).toBeNull();
  });

  it('activates the matching Cornerstone tool from the tool rail', async () => {
    render(<ToolRail />);

    fireEvent.click(screen.getByRole('button', { name: /Zoom \(Z\)/ }));
    await waitFor(() => expect(mocks.setActiveTool).toHaveBeenCalledWith('Zoom'));

    fireEvent.click(screen.getByRole('button', { name: /Pan \(P\)/ }));
    await waitFor(() => expect(mocks.setActiveTool).toHaveBeenCalledWith('Pan'));

    fireEvent.click(screen.getByRole('button', { name: /Scroll \(S\)/ }));
    await waitFor(() => expect(mocks.setActiveTool).toHaveBeenCalledWith('StackScroll'));

    fireEvent.click(screen.getByRole('button', { name: /Window \/ Level \(W\)/ }));
    await waitFor(() => expect(mocks.setActiveTool).toHaveBeenCalledWith('WindowLevel'));

    fireEvent.click(screen.getByRole('button', { name: /Crosshairs \(C\)/ }));
    expect(useUIStore.getState().crosshairsEnabled).toBe(false);
    await waitFor(() => expect(mocks.disableCrosshairs).toHaveBeenCalledTimes(1));
  });

  it('deactivates the active image tool when clicked again', async () => {
    render(<ToolRail />);

    const windowLevelButton = screen.getByRole('button', { name: /Window \/ Level \(W\)/ });

    fireEvent.click(windowLevelButton);

    await waitFor(() => expect(mocks.clearPrimaryTool).toHaveBeenCalledTimes(1));
    expect(useUIStore.getState().activeTool).toBe('none');
    expect(windowLevelButton.getAttribute('data-active')).toBe('false');
  });

  it('shows and activates measurement tools from the tool rail without Cornerstone binding', () => {
    render(<ToolRail />);

    fireEvent.click(screen.getByRole('button', { name: /Distance \(M\)/ }));
    expect(useUIStore.getState().activeTool).toBe('measureDistance');

    fireEvent.click(screen.getByRole('button', { name: /Angle \(A\)/ }));
    expect(useUIStore.getState().activeTool).toBe('measureAngle');

    fireEvent.click(screen.getByRole('button', { name: /Area \(R\)/ }));
    expect(useUIStore.getState().activeTool).toBe('measureArea');

    fireEvent.click(screen.getByRole('button', { name: /HU Probe \(H\)/ }));
    expect(useUIStore.getState().activeTool).toBe('huProbe');
    expect(mocks.setActiveTool).not.toHaveBeenCalledWith('measureDistance');
  });

  it('@links:SRS-053 @testing:T5 the tool rail has no Interpolate, Margin or Boolean, and in the axial view leaves no tool disabled', () => {
    useUIStore.setState({ activeViewport: 'AXIAL' });
    render(<ToolRail />);

    for (const name of [/Interpolate/, /Margin/, /Boolean/]) {
      expect(screen.queryByRole('button', { name }), String(name)).toBeNull();
    }
    const disabledLabels = screen.getAllByRole('button')
      .filter((btn) => (btn as HTMLButtonElement).disabled)
      .map((btn) => btn.getAttribute('aria-label'));
    expect(disabledLabels).toHaveLength(0);
  });

  it('keeps patient selection out of the global title bar', () => {
    renderToolbar();

    expect(screen.queryByRole('button', { name: 'Select patient' })).toBeNull();
    expect(screen.getByRole('button', { name: 'System menu' })).toBeTruthy();
  });

  it('opens the activity inbox from the global title bar', () => {
    addUserActivity({
      title: 'Assigned task',
      message: 'Review contour changes for Ada Lovelace.',
      detail: 'PTV review',
      tone: 'info',
    });

    renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: 'Inbox' }));

    expect(screen.getByRole('heading', { name: 'Activity' })).toBeTruthy();
    expect(screen.getByText('Assigned task')).toBeTruthy();
    expect(screen.getByText('Review contour changes for Ada Lovelace.')).toBeTruthy();
    expect(screen.getByText('PTV review')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Inbox' }).getAttribute('title')).toBe('Inbox · 0 unread');
  });

  it("does not render the 'Submit or track an issue' CTA in the About dialog", () => {
    renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: 'System menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'About this prototype' }));

    expect(screen.getByRole('dialog', { name: 'Issue-driven AI coding prototype' })).toBeTruthy();
    expect(screen.getByText(/independent prototype and is not a treatment planning system/i)).toBeTruthy();
    expect(screen.getByText(/CI\/CD workflows, and compliance documentation were written by AI/i)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'github.com/itercharles/ContourLab' }).getAttribute('href')).toBe(
      'https://github.com/itercharles/ContourLab'
    );
    expect(screen.queryByText('analyze')).toBeNull();
    expect(screen.getByText(/CI auto test/i)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Submit or track an issue/i })).toBeNull();
  });

  describe('DHF artifacts download', () => {
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;

    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    });

    const stubDownload = (headers: Record<string, string>) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('zip', { status: 200, headers })));
      Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
      let saved = '';
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        saved = this.download;
      });
      return { click, saved: () => saved };
    };

    it('fetches the download route and saves the file with the header filename', async () => {
      const { click, saved } = stubDownload({ 'Content-Disposition': 'attachment; filename=dhf-artifacts-run-7.zip' });
      renderToolbar();

      fireEvent.click(screen.getByRole('button', { name: 'DHF Artifacts' }));

      await waitFor(() => expect(click).toHaveBeenCalled());
      expect(fetch).toHaveBeenCalledWith('/api/dhf-artifacts/latest');
      expect(saved()).toBe('dhf-artifacts-run-7.zip');
    });

    it('falls back to dhf-artifacts.zip when the header has no filename', async () => {
      const { click, saved } = stubDownload({});
      renderToolbar();

      fireEvent.click(screen.getByRole('button', { name: 'DHF Artifacts' }));

      await waitFor(() => expect(click).toHaveBeenCalled());
      expect(saved()).toBe('dhf-artifacts.zip');
    });

    it('does not fail on a malformed encoded filename', async () => {
      const { click, saved } = stubDownload({ 'Content-Disposition': "attachment; filename*=UTF-8''%E0%A4%A; filename=ok.zip" });
      renderToolbar();

      fireEvent.click(screen.getByRole('button', { name: 'DHF Artifacts' }));

      await waitFor(() => expect(click).toHaveBeenCalled());
      expect(saved()).toBe('ok.zip');
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('shows an alert when the request rejects', async () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
      renderToolbar();

      fireEvent.click(screen.getByRole('button', { name: 'DHF Artifacts' }));

      expect((await screen.findByRole('alert')).textContent).toContain('network down');
    });

    it('falls back to the HTTP status when the error body is not JSON', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>bad</html>', { status: 502 })));
      renderToolbar();

      fireEvent.click(screen.getByRole('button', { name: 'DHF Artifacts' }));

      expect((await screen.findByRole('alert')).textContent).toContain('HTTP 502');
    });

    it('shows the ProblemDetails detail when the download fails', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
        JSON.stringify({ detail: 'GITHUB_TOKEN environment variable is not configured.' }),
        { status: 503 },
      )));
      renderToolbar();

      fireEvent.click(screen.getByRole('button', { name: 'DHF Artifacts' }));

      expect((await screen.findByRole('alert')).textContent).toContain('GITHUB_TOKEN');
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss DHF download error' }));
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('disables the button while downloading', async () => {
      vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));
      renderToolbar();

      fireEvent.click(screen.getByRole('button', { name: 'DHF Artifacts' }));

      const busy = await screen.findByRole('button', { name: 'Downloading…' }) as HTMLButtonElement;
      expect(busy.disabled).toBe(true);
    });
  });

  it('saves active structure changes from the global title bar @links:SYS-006,CRS-005 @testing:T1', async () => {
    useStructureStore.getState().markSeriesDirty('series-1');

    renderToolbar();

    const saveButton = screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement;
    expect(saveButton.disabled).toBe(false);

    fireEvent.click(saveButton);
    fireEvent.click(await screen.findByRole('button', { name: 'Push to repository' }));

    await waitFor(() => expect(mocks.exportRtstructObject).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.uploadDicomBlobToRepository).toHaveBeenCalled());
    expect(mocks.uploadDicomBlobToRepository).toHaveBeenCalledWith(expect.any(Blob));
    await waitFor(() => expect(useStructureStore.getState().repositoryDirtySeriesUIDs).not.toContain('series-1'));
  });

  it('points the structure set source at the newly saved RTSTRUCT @links:SYS-006 @testing:T2', async () => {
    useStructureStore.getState().markSeriesDirty('series-1');

    renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Push to repository' }));

    await waitFor(() => expect(useStructureStore.getState().structureSets[0].source).toEqual(
      expect.objectContaining({
        type: 'rtstruct',
        label: 'RTSTRUCT Thorax CT Edited',
        sopInstanceUID: 'rtss-sop-new',
        seriesInstanceUID: 'rtss-series-new',
      })
    ));
    expect(useStructureStore.getState().repositoryDirtySeriesUIDs).not.toContain('series-1');
  });

});

describe('Toolbar push to repository @links:SRS-010', () => {
  const activityTitles = () => useActivityStore.getState().activities.map((activity) => activity.title);
  const clickSave = () => fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  const confirmPush = async () =>
    fireEvent.click(await screen.findByRole('button', { name: 'Push to repository' }));

  it('tells the user when the upload fails and keeps the series marked as unsaved @testing:T9', async () => {
    useStructureStore.getState().markSeriesDirty('series-1');
    mocks.uploadDicomBlobToRepository.mockRejectedValueOnce(new Error('Failed to upload DICOM object (500)'));
    renderToolbar();

    clickSave();
    await confirmPush();

    await waitFor(() => expect(activityTitles()).toContain('Push failed'));
    expect(useActivityStore.getState().activities[0].message).toContain('(500)');
    expect(useActivityStore.getState().activities[0].tone).toBe('error');
    expect(useStructureStore.getState().repositoryDirtySeriesUIDs).toContain('series-1');
    expect(useStructureStore.getState().dirtySeriesUIDs).toContain('series-1');
  });

  it('keeps edits made during the upload unsaved and says so @testing:T10', async () => {
    useStructureStore.getState().markSeriesDirty('series-1');
    let finishUpload: () => void = () => {};
    mocks.uploadDicomBlobToRepository.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finishUpload = resolve;
      })
    );
    renderToolbar();

    clickSave();
    await confirmPush();
    await waitFor(() => expect(mocks.uploadDicomBlobToRepository).toHaveBeenCalledTimes(1));
    // The clinician carries on editing while the push is in flight.
    useStructureStore.getState().updateStructure('ss-1', 'structure-1', { name: 'PTV edited meanwhile' });
    finishUpload();

    await waitFor(() => expect(activityTitles()).toContain('Pushed, with newer edits not saved'));
    const state = useStructureStore.getState();
    expect(state.structureSets[0].structures[0].name).toBe('PTV edited meanwhile');
    expect(state.structureSets[0].source).toEqual(expect.objectContaining({ sopInstanceUID: 'rtss-sop-new' }));
    expect(state.repositoryDirtySeriesUIDs).toContain('series-1');
    expect(state.dirtySeriesUIDs).toContain('series-1');
  });

  it('reports success and marks the series saved when nothing changed during the upload @testing:T10', async () => {
    useStructureStore.getState().markSeriesDirty('series-1');
    renderToolbar();

    clickSave();
    await confirmPush();

    await waitFor(() => expect(activityTitles()).toContain('Pushed to repository'));
    expect(useStructureStore.getState().repositoryDirtySeriesUIDs).not.toContain('series-1');
    expect(useStructureStore.getState().dirtySeriesUIDs).not.toContain('series-1');
  });

  it('names the patient, series and repository and sends nothing until confirmed @testing:T16', async () => {
    useStructureStore.getState().markSeriesDirty('series-1');
    renderToolbar();

    clickSave();

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Ada Lovelace');
    expect(dialog.textContent).toContain('123');
    expect(dialog.textContent).toContain('Thorax CT');
    expect(dialog.textContent).toContain('http://repo.test/dicom-web');
    expect(mocks.uploadDicomBlobToRepository).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Push to repository' }));
    await waitFor(() => expect(mocks.uploadDicomBlobToRepository).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sends nothing when the push is cancelled, and the changes stay unsaved @testing:T16', async () => {
    useStructureStore.getState().markSeriesDirty('series-1');
    renderToolbar();

    clickSave();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(activityTitles()).toContain('Push cancelled'));
    expect(mocks.uploadDicomBlobToRepository).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useStructureStore.getState().repositoryDirtySeriesUIDs).toContain('series-1');
  });

  it('treats Escape as cancel @testing:T16', async () => {
    useStructureStore.getState().markSeriesDirty('series-1');
    renderToolbar();

    clickSave();
    await screen.findByRole('dialog');
    fireEvent.keyDown(window, { key: 'Escape' });

    await waitFor(() => expect(activityTitles()).toContain('Push cancelled'));
    expect(mocks.uploadDicomBlobToRepository).not.toHaveBeenCalled();
  });

  it('does not ask when the export is refused, and says why @testing:T16', async () => {
    useStructureStore.getState().markSeriesDirty('series-1');
    mocks.exportRtstructObject.mockRejectedValueOnce(new Error('The images carry no Patient ID'));
    renderToolbar();

    clickSave();

    await waitFor(() => expect(activityTitles()).toContain('Push failed'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.uploadDicomBlobToRepository).not.toHaveBeenCalled();
  });
});

describe('Patient name shown once @links:SRS-030', () => {
  it('@testing:T1 shows the formatted name in the context bar, with the MRN, ID and Unknown patient fallbacks', () => {
    renderToolbar();

    const matches = screen.getAllByText('Ada Lovelace');
    expect(matches).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Ada Lovelace/ }).getAttribute('title')).toBe('Switch patient');

    expect(formatPatientName({ name: {}, mrn: 'MRN-7', id: 'P-7' })).toBe('MRN-7');
    expect(formatPatientName({ name: {}, id: 'P-7' })).toBe('P-7');
    expect(formatPatientName({ name: {} })).toBe('Unknown patient');
  });

  it('@testing:T2 the row with the brand mark and the stepper shows no patient name, with or without a series', () => {
    const { unmount } = renderToolbar();
    const brandRow = screen.getByRole('tablist', { name: 'Case workflow' }).parentElement as HTMLElement;
    expect(within(brandRow).queryByText('Ada Lovelace')).toBeNull();
    unmount();

    useVolumeStore.setState({ loadedSeries: [], activeSeriesUID: null });
    renderToolbar();
    expect(screen.queryByText('No active patient')).toBeNull();
  });
});

describe('Toolbar workflow stepper', () => {
  it('clicking a stage step updates workflowStage in the store', () => {
    renderToolbar();

    fireEvent.click(screen.getByRole('tab', { name: '02 QA' }));
    expect(useUIStore.getState().workflowStage).toBe('qa');

    fireEvent.click(screen.getByRole('tab', { name: '03 Plan' }));
    expect(useUIStore.getState().workflowStage).toBe('plan');

    fireEvent.click(screen.getByRole('tab', { name: '01 Edit' }));
    expect(useUIStore.getState().workflowStage).toBe('edit');
  });

  it('clicking a stage step also updates sidePanelTab in the store', () => {
    renderToolbar();

    fireEvent.click(screen.getByRole('tab', { name: '02 QA' }));
    expect(useUIStore.getState().sidePanelTab).toBe('qa');

    fireEvent.click(screen.getByRole('tab', { name: '01 Edit' }));
    expect(useUIStore.getState().sidePanelTab).toBe('structures');

    fireEvent.click(screen.getByRole('tab', { name: '03 Plan' }));
    expect(useUIStore.getState().sidePanelTab).toBe('structures');
  });

  it('has the stages Edit, QA and Plan, and turns the fourth view from 3D to the DVH on entering Plan only @links:SRS-078 @testing:T1 @testing:T5', () => {
    const mode = () => useDoseStore.getState().fourthViewMode;
    renderToolbar();
    expect(within(screen.getByRole('tablist', { name: 'Case workflow' })).getAllByRole('tab').map((tab) => tab.getAttribute('aria-label'))).toEqual(['01 Edit', '02 QA', '03 Plan']);
    const go = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
    useDoseStore.getState().setFourthViewMode('3d');
    go('02 QA');
    expect(mode()).toBe('3d');
    go('03 Plan');
    expect(mode()).toBe('dvh');
    // Choosing 3D within the stage holds, also when the stage is pressed again.
    useDoseStore.getState().setFourthViewMode('3d');
    go('03 Plan');
    expect(mode()).toBe('3d');
    // A stage passed is not shown as done: nobody said that it is.
    expect(screen.getByRole('tab', { name: '02 QA' }).textContent).toBe('02QA');
    go('01 Edit');
    useDoseStore.getState().setFourthViewMode('bev');
    go('03 Plan');
    expect(mode()).toBe('bev');
    useDoseStore.getState().setFourthViewMode('3d');
  });

  it('marks the current stage as selected', () => {
    useUIStore.setState({ workflowStage: 'qa' });
    renderToolbar();

    const qaTab = screen.getByRole('tab', { name: '02 QA' });
    expect(qaTab.getAttribute('aria-selected')).toBe('true');

    const editTab = screen.getByRole('tab', { name: '01 Edit' });
    expect(editTab.getAttribute('aria-selected')).toBe('false');
  });

  it('switches from dark to light theme in the system menu', () => {
    useUIStore.setState({ theme: 'dark' });
    renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: 'System menu' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Light' }));

    expect(useUIStore.getState().theme).toBe('light');
  });

  it('switches from light to dark theme in the system menu', () => {
    useUIStore.setState({ theme: 'light' });
    renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: 'System menu' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Dark' }));

    expect(useUIStore.getState().theme).toBe('dark');
  });
});

describe('Toolbar Change Requests link', () => {
  it('opens the GitHub new-issue page in a new tab', () => {
    renderToolbar();

    const link = screen.getByRole('link', { name: /Change Requests/ }) as HTMLAnchorElement;
    expect(link.href).toBe('https://github.com/itercharles/ContourLab/issues/new/choose');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(document.querySelector('a[href$="/issues"]')).toBeNull();
  });
});

describe('QA stage contour gating', () => {
  const editControls = ['Edit contour (D)', 'Freehand (F)', 'Polygon (G)', 'Brush (B)', 'Eraser (E)', 'Undo', 'Redo'];

  function renderBoth() {
    render(
      <MemoryRouter>
        <Toolbar />
        <ToolRail />
      </MemoryRouter>
    );
  }

  it.each(['qa', 'plan'] as const)('@links:SRS-037 @links:SYS-004 @testing:T1 @testing:T6 hides contour editing controls and Undo/Redo in %s', (stage) => {
    useUIStore.setState({ workflowStage: stage });
    renderBoth();

    for (const name of editControls) {
      expect(screen.queryByRole('button', { name }), name).toBeNull();
    }
  });

  it('@links:SRS-037 @links:SYS-004 @testing:T5 @testing:T6 shows contour editing controls in Edit', () => {
    for (const stage of ['edit'] as const) {
      useUIStore.setState({ workflowStage: stage });
      const { unmount } = render(
        <MemoryRouter>
          <Toolbar />
          <ToolRail />
        </MemoryRouter>
      );
      for (const name of editControls) {
        expect(screen.queryByRole('button', { name }), `${stage}: ${name}`).not.toBeNull();
      }
      unmount();
    }
  });

  it('@links:SRS-037 @testing:T6 keeps navigation and measurement tools in QA', () => {
    useUIStore.setState({ workflowStage: 'qa' });
    renderBoth();

    for (const name of ['Pan (P)', 'Zoom (Z)', 'Scroll (S)', 'Window / Level (W)']) {
      expect(screen.queryByRole('button', { name }), name).not.toBeNull();
    }
  });
  it('@links:SRS-038 @testing:T4 keeps the Select tool enabled and active-able in QA', () => {
    useUIStore.setState({ workflowStage: 'qa', activeTool: 'none' });
    renderBoth();

    const select = screen.getByRole('button', { name: 'Select (V)' });
    expect((select as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(select);
    expect(useUIStore.getState().activeTool).toBe('pointer');
  });
});
