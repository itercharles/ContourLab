import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import type { ContourSlice, Structure, StructureSet } from '@contourlab/shared-types';
import ContourOverlay from './ContourOverlay';
import { UndoRedoManager } from '../../core/contouring/UndoRedoManager';
import { rasterizeContoursToMask } from '../../core/contouring/sliceMask';
import { installViewerShortcutHandler, stepBrushSize } from '../../core/input/viewerShortcuts';
import { useStructureStore } from '../../core/store/structureStore';
import { useUIStore } from '../../core/store/uiStore';
import { useVolumeStore, type LoadedSeries } from '../../core/store/volumeStore';

const mocks = vi.hoisted(() => ({ getViewport: vi.fn(), getRenderingEngine: vi.fn() }));
vi.mock('../../core/rendering/ViewportManager', () => ({ ViewportManager: { getRenderingEngine: mocks.getRenderingEngine } }));
vi.mock('../../core/debug/clientDebugLog', () => ({ logClientDebug: vi.fn() }));
vi.mock('../../core/rendering/MPRController', () => ({ MPRController: { setActiveTool: vi.fn(), clearPrimaryTool: vi.fn() } }));

const Z = 8;
const volume = {
  seriesUID: 'series-1',
  dimensions: [32, 32, 4] as [number, number, number],
  spacing: [1, 1, 2] as [number, number, number],
  origin: [0, 0, 2] as [number, number, number],
  directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  pixelData: new Float32Array(0),
  windowCenter: 40,
  windowWidth: 400,
};

function series(): LoadedSeries {
  return {
    seriesUID: 'series-1',
    cornerstoneVolumeId: 'volume-1',
    volume,
    series: {
      seriesInstanceUID: 'series-1',
      instances: [
        { sopInstanceUID: 'sop-6', instanceNumber: 1, sliceLocation: 6 },
        { sopInstanceUID: 'sop-8', instanceNumber: 2, sliceLocation: Z },
      ],
    },
  } as unknown as LoadedSeries;
}

function square(min: number, max: number, z = Z): ContourSlice {
  return { referencedSOPInstanceUID: `sop-${z}`, slicePosition: z, isClosed: true, points: new Float32Array([min, min, z, max, min, z, max, max, z, min, max, z]) };
}

function seed(contours: ContourSlice[], tool: 'brush' | 'eraser' | 'freehand') {
  const structure: Structure = { id: 's1', name: 'PTV', type: 'PTV', color: [255, 0, 0], contours, isVisible: true, isLocked: false, volume_cc: 0 };
  const set: StructureSet = { id: 'ss-1', label: 'Set', referencedSeriesUID: 'series-1', structures: [structure], version: 1 };
  useStructureStore.setState({ structureSets: [set], activeStructureSetId: 'ss-1', activeStructureId: 's1', dirtySeriesUIDs: [], repositoryDirtySeriesUIDs: [] });
  useUIStore.setState({ activeTool: tool, workflowStage: 'edit', brushSizeMm: 10, activeViewport: 'AXIAL', maximizedViewport: null });
}

// The view shows `scale` canvas pixels per millimetre, so zoom can be varied.
function useScale(scale: number) {
  mocks.getViewport.mockReturnValue({
    canvasToWorld: ([x, y]: [number, number]) => [x / scale, y / scale, Z] as [number, number, number],
    worldToCanvas: ([x, y]: [number, number, number]) => [x * scale, y * scale] as [number, number],
    getCamera: () => ({ focalPoint: [16, 16, Z] as [number, number, number] }),
    getZoom: () => scale,
  });
}

function renderAxial() {
  const element = document.createElement('div');
  const rect = () => ({ left: 0, top: 0, width: 256, height: 256, right: 256, bottom: 256, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  Object.defineProperty(element, 'clientWidth', { value: 256, configurable: true });
  Object.defineProperty(element, 'clientHeight', { value: 256, configurable: true });
  element.getBoundingClientRect = rect;
  const canvas = document.createElement('canvas');
  canvas.getBoundingClientRect = rect;
  element.appendChild(canvas);
  const result = render(<ContourOverlay viewportId="viewport-axial" viewportElement={element} orientation="AXIAL" />);
  const svg = result.container.querySelector('svg') as SVGSVGElement;
  svg.getBoundingClientRect = rect;
  svg.setPointerCapture = vi.fn();
  svg.releasePointerCapture = vi.fn();
  return { ...result, svg };
}

// Pointer positions are given in millimetres and converted with the scale in use. jsdom's
// PointerEvent drops clientX/Y and shiftKey from its init, so they are set on the event.
type PointerType = 'pointerDown' | 'pointerMove' | 'pointerUp';
interface At { x: number; y: number; shiftKey: boolean }
const at = (scale: number, x: number, y: number, init: { shiftKey?: boolean } = {}): At => ({ x: x * scale, y: y * scale, shiftKey: init.shiftKey ?? false });
function pointer(type: PointerType, svg: SVGSVGElement, point: At) {
  const event = createEvent[type](svg, { button: 0, buttons: 1 });
  Object.defineProperty(event, 'clientX', { value: point.x });
  Object.defineProperty(event, 'clientY', { value: point.y });
  Object.defineProperty(event, 'shiftKey', { value: point.shiftKey });
  Object.defineProperty(event, 'detail', { value: 0 });
  fireEvent(svg, event);
}
const contours = () => useStructureStore.getState().structureSets[0].structures[0].contours;
const filled = (x: number, y: number) => rasterizeContoursToMask(contours().filter((c) => c.slicePosition === Z), volume as never)[y * 32 + x];

describe('Brush and Eraser on the axial view @links:SRS-058', () => {
  const originalRaf = window.requestAnimationFrame;
  beforeEach(() => {
    cleanup();
    UndoRedoManager.clear();
    window.requestAnimationFrame = vi.fn(() => 1);
    mocks.getRenderingEngine.mockReturnValue({ getViewport: mocks.getViewport });
    useScale(4);
    useVolumeStore.setState({ loadedSeries: [series()], activeSeriesUID: 'series-1', isLoading: false, loadError: null });
  });
  afterEach(() => {
    window.requestAnimationFrame = originalRaf;
  });

  it('@testing:T4 the circle shows the size in millimetres at any zoom, and Shift+wheel steps and the [ ] keys change it within 1 to 50 mm', () => {
    seed([square(10.5, 19.5)], 'brush');
    const first = renderAxial();
    pointer('pointerMove', first.svg, at(4, 5, 5));
    // 10 mm across: a 5 mm radius, 20 px at 4 px per mm.
    expect(screen.getByTestId('brush-circle').getAttribute('r')).toBe('20');
    first.unmount();

    useScale(2);
    const second = renderAxial();
    pointer('pointerMove', second.svg, at(2, 5, 5));
    expect(screen.getByTestId('brush-circle').getAttribute('r')).toBe('10');

    const uninstall = installViewerShortcutHandler();
    fireEvent.keyDown(window, { key: ']' });
    expect(useUIStore.getState().brushSizeMm).toBe(11);
    fireEvent.keyDown(window, { key: '[' });
    fireEvent.keyDown(window, { key: '[' });
    expect(useUIStore.getState().brushSizeMm).toBe(9);
    act(() => useUIStore.setState({ brushSizeMm: 50 }));
    fireEvent.keyDown(window, { key: ']' });
    expect(useUIStore.getState().brushSizeMm).toBe(50);
    act(() => useUIStore.setState({ brushSizeMm: 1 }));
    fireEvent.keyDown(window, { key: '[' });
    expect(useUIStore.getState().brushSizeMm).toBe(1);
    uninstall();

    // The wheel uses the same step: 1 mm up to 20 mm, 2 mm above.
    act(() => useUIStore.setState({ brushSizeMm: 20 }));
    stepBrushSize(1);
    expect(useUIStore.getState().brushSizeMm).toBe(22);
    stepBrushSize(-1);
    expect(useUIStore.getState().brushSizeMm).toBe(20);
  });

  it('@testing:T5 the preview shows an adding stroke in the structure colour and a removing stroke as an erase outline', () => {
    seed([square(10.5, 19.5)], 'brush');
    const { svg } = renderAxial();

    pointer('pointerDown', svg, at(4, 15, 15));
    expect(screen.getByTestId('brush-stroke-preview').getAttribute('data-stroke-operation')).toBe('add');
    fireEvent.pointerCancel(svg);

    // Centre just outside the edge, circle touching it: pushes the edge in.
    pointer('pointerDown', svg, at(4, 22, 15));
    expect(screen.getByTestId('brush-stroke-preview').getAttribute('data-stroke-operation')).toBe('subtract');
    fireEvent.pointerCancel(svg);

    pointer('pointerDown', svg, at(4, 15, 15, { shiftKey: true }));
    expect(screen.getByTestId('brush-stroke-preview').getAttribute('data-stroke-operation')).toBe('subtract');
    fireEvent.pointerCancel(svg);
    expect(contours()).toHaveLength(1);
  });

  it('@testing:T6 nothing changes until release, one undo restores the slice, and a click without moving paints one circle', () => {
    seed([square(10.5, 19.5)], 'brush');
    const { svg } = renderAxial();
    const before = contours();

    pointer('pointerDown', svg, at(4, 15, 15));
    pointer('pointerMove', svg, at(4, 20, 15));
    pointer('pointerMove', svg, at(4, 26, 15));
    expect(contours()).toBe(before);
    pointer('pointerUp', svg, at(4, 26, 15));
    expect(filled(26, 15)).toBe(1);
    expect(contours().filter((c) => c.slicePosition === Z)).toHaveLength(1);

    act(() => UndoRedoManager.undo());
    expect(contours().map((c) => Array.from(c.points))).toEqual(before.map((c) => Array.from(c.points)));

    // A click away from the structure paints a separate circle.
    pointer('pointerDown', svg, at(4, 27, 27));
    pointer('pointerUp', svg, at(4, 27, 27));
    expect(filled(27, 27)).toBe(1);
    expect(contours().filter((c) => c.slicePosition === Z)).toHaveLength(2);
  });

  it('@testing:T3 the Eraser removes what the drag sweeps, wherever it starts', () => {
    seed([square(10.5, 19.5)], 'eraser');
    useUIStore.setState({ brushSizeMm: 4 });
    const { svg } = renderAxial();
    pointer('pointerDown', svg, at(4, 15, 4));
    expect(screen.getByTestId('brush-stroke-preview').getAttribute('data-stroke-operation')).toBe('subtract');
    pointer('pointerMove', svg, at(4, 15, 26));
    pointer('pointerUp', svg, at(4, 15, 26));
    expect(filled(15, 15)).toBe(0);
    expect(filled(11, 15)).toBe(1);
    expect(filled(19, 15)).toBe(1);
  });
});

describe('Freehand on the axial view adds to the contours on the slice', () => {
  const originalRaf = window.requestAnimationFrame;
  beforeEach(() => {
    cleanup();
    UndoRedoManager.clear();
    window.requestAnimationFrame = vi.fn(() => 1);
    mocks.getRenderingEngine.mockReturnValue({ getViewport: mocks.getViewport });
    useScale(4);
    useVolumeStore.setState({ loadedSeries: [series()], activeSeriesUID: 'series-1', isLoading: false, loadError: null });
  });
  afterEach(() => {
    window.requestAnimationFrame = originalRaf;
  });

  const drawSquare = (svg: SVGSVGElement, min: number, max: number, init: { shiftKey?: boolean } = {}) => {
    pointer('pointerDown', svg, at(4, min, min, init));
    for (const [x, y] of [[max, min], [max, max], [min, max]]) pointer('pointerMove', svg, at(4, x, y, init));
    pointer('pointerUp', svg, at(4, min, min + 0.5, init));
  };

  it('@links:SYS-004 @testing:T2 @links:SRS-008 @testing:T2 a shape across a contour merges into one, one apart is a second contour, and one undo restores the original', () => {
    seed([square(10.5, 19.5)], 'freehand');
    const { svg } = renderAxial();
    const original = contours();

    drawSquare(svg, 16.3, 24.7);
    expect(contours().filter((c) => c.slicePosition === Z)).toHaveLength(1);
    expect(filled(12, 12)).toBe(1);
    expect(filled(23, 23)).toBe(1);

    act(() => UndoRedoManager.undo());
    expect(contours().map((c) => Array.from(c.points))).toEqual(original.map((c) => Array.from(c.points)));

    drawSquare(svg, 23.3, 28.7);
    expect(contours().filter((c) => c.slicePosition === Z)).toHaveLength(2);
    act(() => UndoRedoManager.undo());
    expect(contours().map((c) => Array.from(c.points))).toEqual(original.map((c) => Array.from(c.points)));
  });

  it('@links:SRS-008 @testing:T6 a shape on a slice with no contour keeps the points as drawn', () => {
    seed([], 'freehand');
    const { svg } = renderAxial();
    drawSquare(svg, 5.3, 12.7);
    const stored = contours().filter((c) => c.slicePosition === Z);
    expect(stored).toHaveLength(1);
    expect(stored[0].points[0]).toBeCloseTo(5.3, 5);
    expect(stored[0].points[1]).toBeCloseTo(5.3, 5);
  });

  it('@links:SYS-004 @testing:T11 with Shift a drawn shape removes only what it covers', () => {
    seed([square(10.5, 19.5)], 'freehand');
    const { svg } = renderAxial();
    drawSquare(svg, 15.3, 24.7, { shiftKey: true });
    expect(filled(18, 18)).toBe(0);
    expect(filled(12, 12)).toBe(1);
  });
});
