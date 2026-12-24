import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import type { ContourSlice } from '@contourlab/shared-types';
import ContourOverlay from './ContourOverlay';
import { UndoRedoManager } from '../../core/contouring/UndoRedoManager';
import { useStructureStore } from '../../core/store/structureStore';
import { useUIStore } from '../../core/store/uiStore';
import { useVolumeStore, type LoadedSeries } from '../../core/store/volumeStore';

const mocks = vi.hoisted(() => ({ getViewport: vi.fn(), getRenderingEngine: vi.fn() }));

vi.mock('../../core/rendering/ViewportManager', () => ({
  ViewportManager: { getRenderingEngine: mocks.getRenderingEngine },
}));
vi.mock('../../core/debug/clientDebugLog', () => ({ logClientDebug: vi.fn() }));

const POSITIONS = [10, 12, 14, 16];
// The axial view shows z = 10; the centre of the sagittal and the coronal view lies at z = 14.
const FOCAL_Z = { 'viewport-axial': 10, 'viewport-sagittal': 14, 'viewport-coronal': 14 } as const;

function makeSeries(): LoadedSeries {
  return {
    seriesUID: 'series-1',
    cornerstoneVolumeId: 'volume-1',
    volume: {
      seriesUID: 'series-1', dimensions: [32, 32, 4], spacing: [1, 1, 2], origin: [0, 0, 10],
      directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1], pixelData: new Float32Array(32 * 32 * 4),
      windowCenter: 40, windowWidth: 400,
    },
    patient: { id: 'p', mrn: '1', name: { given: 'A', family: 'B' }, dateOfBirth: '2000-01-01', studies: [] },
    study: { studyInstanceUID: 'study-1', studyDate: '2026-04-21', series: [] },
    series: {
      seriesInstanceUID: 'series-1', seriesDescription: 'CT', modality: 'CT',
      instances: POSITIONS.map((z, index) => ({ sopInstanceUID: `sop-${index}`, instanceNumber: index + 1, sliceLocation: z })),
    },
  };
}

const square = (z: number, low = 4.5, high = 25.5, position = z): ContourSlice => ({
  referencedSOPInstanceUID: `sop-${(z - 10) / 2}`,
  slicePosition: position,
  isClosed: true,
  points: new Float32Array([low, low, z, high, low, z, high, high, z, low, high, z]),
});

const contours = () => useStructureStore.getState().structureSets[0].structures[0].contours;
const imagesWithContours = () => contours().map((contour) => contour.referencedSOPInstanceUID);

function seed(list: ContourSlice[], isLocked = false) {
  useStructureStore.setState({
    structureSets: [{
      id: 'set-1', label: 'Set', referencedSeriesUID: 'series-1', version: 1,
      structures: [{ id: 'a', name: 'A', type: 'OAR', color: [255, 0, 0], isLocked, contours: list }],
    }],
    activeStructureSetId: 'set-1', activeStructureId: 'a', dirtySeriesUIDs: [], repositoryDirtySeriesUIDs: [],
  });
}

function renderViews() {
  const element = document.createElement('div');
  return render(
    <>
      <ContourOverlay viewportId="viewport-axial" viewportElement={element} orientation="AXIAL" />
      <ContourOverlay viewportId="viewport-sagittal" viewportElement={element} orientation="SAGITTAL" />
      <ContourOverlay viewportId="viewport-coronal" viewportElement={element} orientation="CORONAL" />
    </>
  );
}

describe('Delete key with a contour tool active @links:SRS-055', () => {
  beforeEach(() => {
    UndoRedoManager.clear();
    mocks.getViewport.mockImplementation((id: keyof typeof FOCAL_Z) => ({
      canvasToWorld: ([x, y]: [number, number]) => [x, y, FOCAL_Z[id]] as [number, number, number],
      worldToCanvas: ([x, y]: [number, number, number]) => [x, y] as [number, number],
      getCamera: () => ({ focalPoint: [16, 16, FOCAL_Z[id]] as [number, number, number] }),
      getZoom: () => 1,
    }));
    mocks.getRenderingEngine.mockReturnValue({ getViewport: mocks.getViewport });
    useVolumeStore.setState({ loadedSeries: [makeSeries()], activeSeriesUID: 'series-1', isLoading: false, loadError: null });
    useUIStore.setState({
      activeTool: 'brush', workflowStage: 'edit', activeViewport: 'AXIAL', maximizedViewport: null, sliceActionMessage: null,
    });
  });

  it('removes the contours of the axial slice shown and of no other slice, in one step @testing:T5', () => {
    seed(POSITIONS.map((z) => square(z)));
    renderViews();

    fireEvent.keyDown(window, { key: 'Delete' });
    expect(imagesWithContours()).toEqual(['sop-1', 'sop-2', 'sop-3']);
    expect(useUIStore.getState().sliceActionMessage).toEqual({ ok: true, message: 'Cleared A on this slice.' });

    UndoRedoManager.undo();
    expect(imagesWithContours()).toEqual(['sop-0', 'sop-1', 'sop-2', 'sop-3']);
    expect(UndoRedoManager.canUndo()).toBe(false);
  });

  it('removes the outline and the hole of a slice when their positions differ by rounding @testing:T5', () => {
    seed([square(10), square(10, 10.5, 20.5, 10.000000000000002), square(12)]);
    renderViews();

    fireEvent.keyDown(window, { key: 'Delete' });
    expect(imagesWithContours()).toEqual(['sop-1']);
  });

  it.each([
    ['the sagittal view is active', { activeViewport: 'SAGITTAL' as const }],
    ['the coronal view is maximised', { maximizedViewport: 'CORONAL' as const }],
  ])('changes nothing and says why when %s @testing:T6', (_name, ui) => {
    seed(POSITIONS.map((z) => square(z)));
    useUIStore.setState(ui);
    renderViews();

    fireEvent.keyDown(window, { key: 'Delete' });
    expect(contours()).toHaveLength(4);
    expect(UndoRedoManager.canUndo()).toBe(false);
    expect(useUIStore.getState().sliceActionMessage).toMatchObject({ ok: false, message: expect.stringContaining('axial view') });
  });

  it('refuses a locked structure with the message of Clear slice @testing:T6', () => {
    seed(POSITIONS.map((z) => square(z)), true);
    renderViews();

    fireEvent.keyDown(window, { key: 'Delete' });
    expect(contours()).toHaveLength(4);
    expect(useUIStore.getState().sliceActionMessage).toEqual({ ok: false, message: 'Unlock A before clearing a slice.' });
  });

  it.each([
    ['a measurement tool active', { activeTool: 'measureDistance' as const }],
    ['the QA stage and a measurement tool active', { activeTool: 'measureDistance' as const, workflowStage: 'qa' as const }],
    ['the Edit contour tool active', { activeTool: 'edit' as const }],
  ])('leaves the contours alone with %s @testing:T7', (_name, ui) => {
    seed(POSITIONS.map((z) => square(z)));
    useUIStore.setState(ui);
    renderViews();

    fireEvent.keyDown(window, { key: 'Delete' });
    expect(contours()).toHaveLength(4);
    expect(UndoRedoManager.canUndo()).toBe(false);
  });
});
