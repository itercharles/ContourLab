import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import type { MeasurementAnnotation } from '@contourlab/shared-types';
import ContourOverlay from './ContourOverlay';
import { useMeasurementStore } from '../../core/store/measurementStore';
import { useStructureStore } from '../../core/store/structureStore';
import { useUIStore } from '../../core/store/uiStore';
import { useVolumeStore, type LoadedSeries } from '../../core/store/volumeStore';

const mocks = vi.hoisted(() => ({ getViewport: vi.fn(), getRenderingEngine: vi.fn() }));

vi.mock('../../core/rendering/ViewportManager', () => ({
  ViewportManager: { getRenderingEngine: mocks.getRenderingEngine },
}));
vi.mock('../../core/debug/clientDebugLog', () => ({ logClientDebug: vi.fn() }));

type Point = [number, number, number];
const VIEWS = { 'viewport-axial': 'AXIAL', 'viewport-sagittal': 'SAGITTAL', 'viewport-coronal': 'CORONAL' } as const;
type ViewId = keyof typeof VIEWS;
let focal: Point;
const elements = {} as Record<ViewId, HTMLDivElement>;

const series = {
  seriesUID: 'series-1',
  volume: {
    seriesUID: 'series-1', dimensions: [32, 32, 4], spacing: [1, 1, 2], origin: [0, 0, 10],
    directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1], pixelData: new Float32Array(32 * 32 * 4),
  },
  series: {
    instances: [10, 12, 14, 16].map((z, index) => ({ sopInstanceUID: `sop-${index}`, instanceNumber: index + 1, sliceLocation: z })),
  },
} as unknown as LoadedSeries;

const distance = (label: string, a: Point, b: Point): MeasurementAnnotation => ({ id: label, kind: 'distance', points: [a, b], label });

/** Points on the canvas of a view: the two axes that are not the one the view looks along. */
const world = (id: ViewId, [x, y]: [number, number]): Point =>
  VIEWS[id] === 'AXIAL' ? [x, y, focal[2]] : VIEWS[id] === 'SAGITTAL' ? [focal[0], x, y] : [x, focal[1], y];

const stored = (id: ViewId) => (useMeasurementStore.getState().bySeries['series-1']?.[id] ?? []).map((entry) => entry.label);
const shown = (label: string) => screen.queryAllByText(label).length > 0;
const press = (key: string) => fireEvent.keyDown(window, { key });

function scrollTo(point: Point) {
  focal = point;
  act(() => {
    for (const element of Object.values(elements)) element.dispatchEvent(new Event('CORNERSTONE_IMAGE_RENDERED'));
  });
}

function renderViews(entries: Partial<Record<ViewId, MeasurementAnnotation[]>>) {
  useMeasurementStore.setState({ bySeries: { 'series-1': entries as Record<string, MeasurementAnnotation[]> }, notice: null });
  const ids = Object.keys(VIEWS) as ViewId[];
  for (const id of ids) elements[id] = document.createElement('div');
  const result = render(
    <>
      {ids.map((id) => (
        <div key={id} data-testid={id}>
          <ContourOverlay viewportId={id} viewportElement={elements[id]} orientation={VIEWS[id]} />
        </div>
      ))}
    </>
  );
  return (id: ViewId, x: number, y: number) => {
    const svg = result.getByTestId(id).querySelector('svg') as SVGSVGElement;
    const event = createEvent.pointerDown(svg, { button: 0, buttons: 1 });
    Object.defineProperty(event, 'clientX', { value: x });
    Object.defineProperty(event, 'clientY', { value: y });
    fireEvent(svg, event);
  };
}

beforeEach(() => {
  focal = [16, 16, 10];
  mocks.getViewport.mockImplementation((id: ViewId) => ({
    canvasToWorld: (point: [number, number]) => world(id, point),
    worldToCanvas: ([x, y, z]: Point) => (VIEWS[id] === 'AXIAL' ? [x, y] : VIEWS[id] === 'SAGITTAL' ? [y, z] : [x, z]),
    getCamera: () => ({ focalPoint: focal }),
    getZoom: () => 1,
  }));
  mocks.getRenderingEngine.mockReturnValue({ getViewport: mocks.getViewport });
  useVolumeStore.setState({ loadedSeries: [series], activeSeriesUID: 'series-1', isLoading: false, loadError: null });
  useStructureStore.setState({ structureSets: [], activeStructureSetId: null, activeStructureId: null });
  useUIStore.setState({ activeTool: 'measureDistance', workflowStage: 'edit', activeViewport: null, maximizedViewport: null });
});

describe('measurements and the plane shown @links:SRS-041', () => {
  it.each([
    ['viewport-axial', 2, 2],
    ['viewport-sagittal', 0, 1],
    ['viewport-coronal', 1, 1],
  ] as const)('shows a measurement of %s only on the plane it was placed on @testing:T7', (id, axis, step) => {
    renderViews({ [id]: [distance('5.0 mm', world(id, [4, 12]), world(id, [9, 12]))] });
    expect(shown('5.0 mm')).toBe(true);

    const away: Point = [...focal];
    away[axis] += step;
    const back = focal;
    scrollTo(away);
    expect(shown('5.0 mm')).toBe(false);
    scrollTo(back);
    expect(shown('5.0 mm')).toBe(true);
  });

  it('shows a measurement between two slices on each of the two and on no other @testing:T7', () => {
    renderViews({ 'viewport-axial': [distance('7.0 mm', [4, 4, 10], [4, 9, 14])] });
    const visible = [10, 12, 14, 16].map((z) => {
      scrollTo([16, 16, z]);
      return shown('7.0 mm');
    });
    expect(visible).toEqual([true, false, true, false]);
  });

  it.each(['Delete', 'Backspace', 'Escape'])('%s never removes a measurement that is not shown @testing:T8', (key) => {
    renderViews({ 'viewport-axial': [distance('here', [4, 4, 10], [9, 4, 10]), distance('elsewhere', [4, 4, 14], [9, 4, 14])] });

    press(key);
    expect(stored('viewport-axial')).toEqual(['elsewhere']);
    press(key);
    expect(stored('viewport-axial')).toEqual(['elsewhere']);
  });
});

describe('one key press and the views @links:SRS-041', () => {
  const each = () => ({
    'viewport-axial': [distance('a', [4, 4, 10], [9, 4, 10])],
    'viewport-sagittal': [distance('s', [16, 4, 12], [16, 9, 12])],
    'viewport-coronal': [distance('c', [4, 16, 12], [9, 16, 12])],
  });

  it.each([
    ['the axial view when none was used yet', {}, [[], ['s'], ['c']]],
    ['the sagittal view when it is active', { activeViewport: 'SAGITTAL' as const }, [['a'], [], ['c']]],
    ['the maximised view', { activeViewport: 'AXIAL' as const, maximizedViewport: 'CORONAL' as const }, [['a'], ['s'], []]],
  ])('removes one measurement, that of %s @testing:T8', (_name, ui, left) => {
    for (const key of ['Delete', 'Backspace', 'Escape']) {
      useUIStore.setState(ui);
      renderViews(each());
      press(key);
      expect([stored('viewport-axial'), stored('viewport-sagittal'), stored('viewport-coronal')]).toEqual(left);
      cleanup();
    }
  });

  it('Escape during a measurement cancels it and removes none @testing:T9', () => {
    const click = renderViews(each());
    click('viewport-sagittal', 5, 12);
    act(() => useUIStore.setState({ activeViewport: 'SAGITTAL' }));

    press('Escape');
    expect([stored('viewport-axial'), stored('viewport-sagittal'), stored('viewport-coronal')]).toEqual([['a'], ['s'], ['c']]);
  });

  it('a measurement begun in one view is dropped when another view is used @testing:T9', () => {
    const click = renderViews({});
    click('viewport-axial', 5, 12);
    act(() => useUIStore.setState({ activeViewport: 'SAGITTAL' }));
    act(() => useUIStore.setState({ activeViewport: 'AXIAL' }));

    click('viewport-axial', 9, 12);
    expect(stored('viewport-axial')).toEqual([]);
  });
});
