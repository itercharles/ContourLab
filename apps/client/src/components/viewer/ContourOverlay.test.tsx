import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { act, createEvent, fireEvent, render, screen } from '@testing-library/react';
import ContourOverlay from './ContourOverlay';
import { useUIStore } from '../../core/store/uiStore';
import { useVolumeStore, type LoadedSeries } from '../../core/store/volumeStore';
import { useStructureStore } from '../../core/store/structureStore';
import { useMeasurementStore } from '../../core/store/measurementStore';
import { installMeasurementPersistence } from '../../core/measurement/measurementPersistence';
import { installFakeMeasurementDb, settle as settleStorage } from '../../core/measurement/measurementTestDb';

const mocks = vi.hoisted(() => ({
  getViewport: vi.fn(),
  getRenderingEngine: vi.fn(),
  logClientDebug: vi.fn(),
}));

vi.mock('../../core/rendering/ViewportManager', () => ({
  ViewportManager: {
    getRenderingEngine: mocks.getRenderingEngine,
  },
}));

vi.mock('../../core/debug/clientDebugLog', () => ({
  logClientDebug: mocks.logClientDebug,
}));

function makeLoadedSeries(): LoadedSeries {
  return {
    seriesUID: 'series-1',
    cornerstoneVolumeId: 'volume-1',
    volume: {
      seriesUID: 'series-1',
      dimensions: [32, 32, 4],
      spacing: [1, 1, 2],
      origin: [0, 0, 0],
      directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      pixelData: new Float32Array(32 * 32 * 4),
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
      studyDate: '2026-04-21',
      series: [],
    },
    series: {
      seriesInstanceUID: 'series-1',
      seriesDescription: 'Planning CT',
      modality: 'CT',
      instances: [
        { sopInstanceUID: 'sop-1', instanceNumber: 1, sliceLocation: 6 },
        { sopInstanceUID: 'sop-2', instanceNumber: 2, sliceLocation: 8 },
      ],
    },
  };
}

const settle = () => act(async () => { await settleStorage(); });

describe('ContourOverlay measurements', () => {
  const originalRequestAnimationFrame = window.requestAnimationFrame;
  const originalCancelAnimationFrame = window.cancelAnimationFrame;
  let fakeDb: ReturnType<typeof installFakeMeasurementDb>;
  let uninstallPersistence: () => void;

  beforeEach(() => {
    vi.clearAllMocks();
    fakeDb = installFakeMeasurementDb();
    useMeasurementStore.setState({ bySeries: {}, notice: null });
    window.requestAnimationFrame = vi.fn(() => 1);
    window.cancelAnimationFrame = vi.fn();
    mocks.getViewport.mockReturnValue({
      canvasToWorld: (point: [number, number]) => [Number.isFinite(point[0]) ? point[0] : 0, Number.isFinite(point[1]) ? point[1] : 0, 8] as [number, number, number],
      worldToCanvas: (point: [number, number, number]) => [
        Number.isFinite(point[0]) ? point[0] : 0,
        Number.isFinite(point[1]) ? point[1] : 0,
      ] as [number, number],
      getIntensityFromWorld: vi.fn(() => 24),
      getCamera: () => ({ focalPoint: [0, 0, 8] as [number, number, number] }),
      getZoom: () => 1,
    });
    mocks.getRenderingEngine.mockReturnValue({
      getViewport: mocks.getViewport,
    });
    useUIStore.setState({
      activeTool: 'huProbe',
      activeStructureOperationPanel: null,
      windowLevelPreset: 'softTissue',
      brushRadius: 10,
      rightSidebarOpen: true,
      leftSidebarOpen: false,
      crosshairsEnabled: true,
      activeViewport: null,
    });
    useVolumeStore.setState({
      loadedSeries: [makeLoadedSeries()],
      activeSeriesUID: 'series-1',
      isLoading: false,
      loadError: null,
    });
    useStructureStore.setState({
      structureSets: [],
      activeStructureSetId: null,
      activeStructureId: null,
      dirtySeriesUIDs: [],
      repositoryDirtySeriesUIDs: [],
    });
    uninstallPersistence = installMeasurementPersistence();
  });

  afterEach(() => {
    uninstallPersistence();
    window.requestAnimationFrame = originalRequestAnimationFrame;
    window.cancelAnimationFrame = originalCancelAnimationFrame;
  });

  function renderOverlay() {
    const viewportElement = document.createElement('div');
    Object.defineProperty(viewportElement, 'clientWidth', { value: 256, configurable: true });
    Object.defineProperty(viewportElement, 'clientHeight', { value: 256, configurable: true });
    viewportElement.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 256,
        height: 256,
        right: 256,
        bottom: 256,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    const canvas = document.createElement('canvas');
    canvas.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 256,
        height: 256,
        right: 256,
        bottom: 256,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    viewportElement.appendChild(canvas);

    const result = render(
      <ContourOverlay
        viewportId="viewport-axial"
        viewportElement={viewportElement}
        orientation="AXIAL"
      />
    );

    const svg = result.container.querySelector('svg') as SVGSVGElement;
    svg.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 256,
        height: 256,
        right: 256,
        bottom: 256,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    return { ...result, svg };
  }

  it('creates and deletes the latest HU probe with Delete', () => {
    const { svg } = renderOverlay();

    fireEvent.pointerDown(svg, { clientX: 24, clientY: 30, button: 0, buttons: 1 });
    expect(screen.getAllByText('24 HU').length).toBeGreaterThan(0);

    fireEvent.keyDown(window, { key: 'Delete' });
    expect(screen.queryAllByText('24 HU')).toHaveLength(0);
  });

  it('removes the selected measurement instead of always deleting the latest one', () => {
    mocks.getViewport.mockReturnValue({
      canvasToWorld: (point: [number, number]) => [Number.isFinite(point[0]) ? point[0] : 0, Number.isFinite(point[1]) ? point[1] : 0, 8] as [number, number, number],
      worldToCanvas: (point: [number, number, number]) => [
        Number.isFinite(point[0]) ? point[0] : 0,
        Number.isFinite(point[1]) ? point[1] : 0,
      ] as [number, number],
      getIntensityFromWorld: vi.fn()
        .mockReturnValueOnce(24)
        .mockReturnValueOnce(80),
      getCamera: () => ({ focalPoint: [0, 0, 8] as [number, number, number] }),
      getZoom: () => 1,
    });

    const { svg } = renderOverlay();

    fireEvent.pointerDown(svg, { clientX: 24, clientY: 30, button: 0, buttons: 1 });
    fireEvent.pointerDown(svg, { clientX: 80, clientY: 42, button: 0, buttons: 1 });

    expect(screen.getAllByText('24 HU').length).toBeGreaterThan(0);
    expect(screen.getAllByText('80 HU').length).toBeGreaterThan(0);

    fireEvent.pointerDown(screen.getAllByText('24 HU')[0]);
    fireEvent.keyDown(window, { key: 'Delete' });

    expect(screen.queryAllByText('24 HU')).toHaveLength(0);
    expect(screen.getAllByText('80 HU').length).toBeGreaterThan(0);
  });

  // A reload: the page's memory is gone, browser-local storage is not.
  async function reload(view: { unmount: () => void }) {
    view.unmount();
    uninstallPersistence();
    useMeasurementStore.setState({ bySeries: {}, notice: null });
    uninstallPersistence = installMeasurementPersistence();
    const next = renderOverlay();
    await settle();
    return next;
  }

  it('@links:SYS-019 @testing:T1 a placed measurement is shown again, with the same value, after a reload', async () => {
    const first = renderOverlay();
    await settle();
    fireEvent.pointerDown(first.svg, { clientX: 24, clientY: 30, button: 0, buttons: 1 });
    await settle();
    expect(screen.getAllByText('24 HU').length).toBeGreaterThan(0);

    mocks.getViewport.mockReturnValue({ ...mocks.getViewport(), getIntensityFromWorld: vi.fn(() => 99) });
    await reload(first);

    expect(screen.getAllByText('24 HU').length).toBeGreaterThan(0);
    expect(screen.queryAllByText('99 HU')).toHaveLength(0);
  });

  it('@links:SYS-019 @testing:T2 a removed measurement does not come back after a reload', async () => {
    const first = renderOverlay();
    await settle();
    fireEvent.pointerDown(first.svg, { clientX: 24, clientY: 30, button: 0, buttons: 1 });
    await settle();
    fireEvent.keyDown(window, { key: 'Delete' });
    await settle();

    await reload(first);

    expect(screen.queryAllByText('24 HU')).toHaveLength(0);
  });

  for (const key of ['Delete', 'Backspace', 'Escape']) {
    it(`@links:SRS-041 @testing:T3 ${key} removes the measurement from storage as well`, async () => {
      const { svg } = renderOverlay();
      await settle();
      fireEvent.pointerDown(svg, { clientX: 24, clientY: 30, button: 0, buttons: 1 });
      await settle();
      expect((fakeDb.records.get('series-1') as { entries: unknown[] }).entries).toHaveLength(1);

      fireEvent.keyDown(window, { key });
      await settle();

      expect((fakeDb.records.get('series-1') as { entries: unknown[] }).entries).toHaveLength(0);
    });
  }

  it('@links:SRS-042 @testing:T1 a failed save shows the message and keeps the measurement on screen', async () => {
    const { svg } = renderOverlay();
    await settle();
    fakeDb.failWrites = true;

    fireEvent.pointerDown(svg, { clientX: 24, clientY: 30, button: 0, buttons: 1 });
    await settle();

    expect(screen.getByText('Measurements could not be saved: storage is full')).toBeTruthy();
    expect(screen.getAllByText('24 HU').length).toBeGreaterThan(0);
  });

  // jsdom has no PointerEvent, so clientX/clientY are not carried by fireEvent.pointerDown.
  function clickAt(svg: SVGSVGElement, clientX: number, clientY: number) {
    const event = createEvent.pointerDown(svg, { button: 0, buttons: 1 });
    Object.defineProperty(event, 'clientX', { value: clientX });
    Object.defineProperty(event, 'clientY', { value: clientY });
    fireEvent(svg, event);
  }

  function seedStructures(workflowStage: 'edit' | 'qa') {
    const ring = (x: number, y: number, size: number) =>
      new Float32Array([x, y, 8, x + size, y, 8, x + size, y + size, 8, x, y + size, 8]);
    const base = { type: 'OAR' as const, color: [255, 0, 0] as [number, number, number] };
    useStructureStore.setState({
      structureSets: [
        {
          id: 'set-1',
          label: 'Set',
          referencedSeriesUID: 'series-1',
          version: 1,
          structures: [
            { ...base, id: 'a', name: 'A', contours: [{ referencedSOPInstanceUID: 'sop-2', slicePosition: 8, points: ring(20, 20, 60), isClosed: true }] },
            { ...base, id: 'hidden', name: 'Hidden', isVisible: false, contours: [{ referencedSOPInstanceUID: 'sop-2', slicePosition: 8, points: ring(150, 150, 60), isClosed: true }] },
          ],
        },
      ],
      activeStructureSetId: 'set-1',
      activeStructureId: null,
    });
    useUIStore.setState({ activeTool: 'pointer', workflowStage });
  }

  it('@links:SRS-038 @testing:T3 Select picks a visible contour and clears on empty space', () => {
    seedStructures('edit');
    const { svg } = renderOverlay();

    clickAt(svg, 20, 50);
    expect(useStructureStore.getState().activeStructureId).toBe('a');

    clickAt(svg, 150, 180);
    expect(useStructureStore.getState().activeStructureId).toBeNull();

    clickAt(svg, 180, 180);
    expect(useStructureStore.getState().activeStructureId).toBeNull();
  });

  it('@links:SRS-038 @testing:T4 Select works in QA without changing contours', () => {
    seedStructures('qa');
    const { svg } = renderOverlay();
    const before = useStructureStore.getState().structureSets;

    clickAt(svg, 50, 50);

    expect(useStructureStore.getState().activeStructureId).toBe('a');
    expect(useStructureStore.getState().structureSets).toBe(before);
  });
});
