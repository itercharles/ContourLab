import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createEvent, fireEvent, render } from '@testing-library/react';
import type { StructureSet } from '@contourlab/shared-types';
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

type Orientation = 'AXIAL' | 'SAGITTAL';

// Two patients with the same geometry: 32 x 32 x 4 volumes, 2 mm slices from z = 10, 8 canvas px to the mm.
function makeSeries(uid: string): LoadedSeries {
  return {
    seriesUID: uid,
    cornerstoneVolumeId: 'volume-1',
    volume: {
      seriesUID: 'series-1',
      dimensions: [32, 32, 4],
      spacing: [1, 1, 2],
      origin: [0, 0, 10],
      directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      pixelData: new Float32Array(32 * 32 * 4),
      windowCenter: 40,
      windowWidth: 400,
    },
    patient: { id: 'p', mrn: '1', name: { given: 'A', family: 'B' }, dateOfBirth: '2000-01-01', studies: [] },
    study: { studyInstanceUID: 'study-1', studyDate: '2026-04-21', series: [] },
    series: {
      seriesInstanceUID: 'series-1',
      seriesDescription: 'CT',
      modality: 'CT',
      instances: [10, 12, 14, 16].map((z, index) => ({
        sopInstanceUID: `sop-${index}`,
        instanceNumber: index + 1,
        sliceLocation: z,
      })),
    },
  };
}

const setOf = (uid: string): StructureSet => ({
  id: `set-${uid}`,
  label: 'Set',
  referencedSeriesUID: uid,
  version: 1,
  structures: [{ id: 'roi-1', name: 'A', type: 'OAR', color: [255, 0, 0], isLocked: false, contours: [] }],
});

const rect = () =>
  ({ left: 0, top: 0, width: 256, height: 256, right: 256, bottom: 256, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

function renderView(orientation: Orientation) {
  const viewportElement = document.createElement('div');
  Object.defineProperty(viewportElement, 'clientWidth', { value: 256, configurable: true });
  Object.defineProperty(viewportElement, 'clientHeight', { value: 256, configurable: true });
  viewportElement.getBoundingClientRect = rect;
  const canvas = document.createElement('canvas');
  canvas.getBoundingClientRect = rect;
  viewportElement.appendChild(canvas);
  mocks.getViewport.mockReturnValue(
    orientation === 'AXIAL'
      ? {
          canvasToWorld: ([x, y]: [number, number]) => [x / 8, y / 8, 12],
          worldToCanvas: ([x, y]: [number, number, number]) => [x * 8, y * 8],
          getCamera: () => ({ focalPoint: [16, 16, 12] }),
          getZoom: () => 1,
        }
      : {
          canvasToWorld: ([x, y]: [number, number]) => [10, x / 8, y / 8],
          worldToCanvas: ([, y, z]: [number, number, number]) => [y * 8, z * 8],
          getCamera: () => ({ focalPoint: [10, 16, 13] }),
          getZoom: () => 1,
        }
  );
  const { container } = render(
    <ContourOverlay viewportId="viewport" viewportElement={viewportElement} orientation={orientation} />
  );
  const svg = container.querySelector('svg') as SVGSVGElement;
  svg.getBoundingClientRect = rect;
  return svg;
}

function pointer(svg: SVGSVGElement, type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number, y: number) {
  const event = createEvent[type](svg, { button: 0, buttons: 1 });
  Object.defineProperty(event, 'clientX', { value: x });
  Object.defineProperty(event, 'clientY', { value: y });
  Object.defineProperty(event, 'detail', { value: 0 });
  fireEvent(svg, event);
}

const contourCounts = () => useStructureStore.getState().structureSets.map((set) => set.structures[0].contours.length);

/** Patient B is shown and its structure set selected, as when its load ends. */
const switchToB = () => act(() => {
  useVolumeStore.setState({ activeSeriesUID: 'b' });
  useStructureStore.setState({ activeStructureSetId: 'set-b', activeStructureId: 'roi-1' });
});

beforeEach(() => {
  vi.clearAllMocks();
  UndoRedoManager.clear();
  SVGElement.prototype.setPointerCapture = vi.fn();
  SVGElement.prototype.releasePointerCapture = vi.fn();
  mocks.getRenderingEngine.mockReturnValue({ getViewport: mocks.getViewport });
  useVolumeStore.setState({ loadedSeries: [makeSeries('a'), makeSeries('b')], activeSeriesUID: 'a', imagesPendingSeriesUID: null, isLoading: false, loadError: null });
  useStructureStore.setState({
    structureSets: [setOf('a'), setOf('b')],
    activeStructureSetId: 'set-a',
    activeStructureId: 'roi-1',
    dirtySeriesUIDs: [],
    repositoryDirtySeriesUIDs: [],
  });
});

// y stays within the volume's z range (10 to 16 mm) in the sagittal view.
const CORNERS: Array<[number, number]> = [[80, 88], [160, 88], [160, 120], [80, 120]];

describe('an outline begun on one patient and the image set changes @links:SRS-073', () => {
  it.each<Orientation>(['AXIAL', 'SAGITTAL'])('a polygon is not finished on the other patient (%s) @testing:T7', (orientation) => {
    useUIStore.setState({ activeTool: 'polygon', workflowStage: 'edit' });
    const svg = renderView(orientation);
    CORNERS.forEach(([x, y]) => { pointer(svg, 'pointerDown', x, y); pointer(svg, 'pointerUp', x, y); });
    switchToB();
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(contourCounts()).toEqual([0, 0]);
  });

  it.each<[Orientation, 'freehand' | 'brush']>([
    ['AXIAL', 'freehand'], ['AXIAL', 'brush'], ['SAGITTAL', 'freehand'], ['SAGITTAL', 'brush'],
  ])('a drag under way is not applied to the other patient (%s, %s) @testing:T7', (orientation, tool) => {
    useUIStore.setState({ activeTool: tool, workflowStage: 'edit', brushSizeMm: 5 });
    const svg = renderView(orientation);
    pointer(svg, 'pointerDown', ...CORNERS[0]);
    pointer(svg, 'pointerMove', ...CORNERS[1]);
    pointer(svg, 'pointerMove', ...CORNERS[2]);
    switchToB();
    pointer(svg, 'pointerMove', ...CORNERS[3]);
    pointer(svg, 'pointerUp', ...CORNERS[3]);
    expect(contourCounts()).toEqual([0, 0]);
  });

  it('nothing is drawn while the views still show the other images @testing:T6', () => {
    useUIStore.setState({ activeTool: 'freehand', workflowStage: 'edit' });
    useVolumeStore.setState({ activeSeriesUID: 'b', imagesPendingSeriesUID: 'b' });
    useStructureStore.setState({ activeStructureSetId: 'set-b' });
    const svg = renderView('AXIAL');
    const drag = () => {
      pointer(svg, 'pointerDown', ...CORNERS[0]);
      CORNERS.slice(1).forEach((corner) => pointer(svg, 'pointerMove', ...corner));
      pointer(svg, 'pointerUp', ...CORNERS[3]);
    };
    drag();
    expect(contourCounts()).toEqual([0, 0]);
    act(() => useVolumeStore.getState().setImagesPending(null));
    drag();
    expect(contourCounts()).toEqual([0, 1]);
  });

  it('without a change of image set the same drag is saved', () => {
    useUIStore.setState({ activeTool: 'freehand', workflowStage: 'edit' });
    const svg = renderView('AXIAL');
    pointer(svg, 'pointerDown', ...CORNERS[0]);
    CORNERS.slice(1).forEach((corner) => pointer(svg, 'pointerMove', ...corner));
    pointer(svg, 'pointerUp', ...CORNERS[3]);
    expect(contourCounts()).toEqual([1, 0]);
  });
});
