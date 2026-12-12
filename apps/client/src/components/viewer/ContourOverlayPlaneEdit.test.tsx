import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createEvent, fireEvent, render, screen } from '@testing-library/react';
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

// Sagittal view of a 32 x 32 x 4 volume (2 mm slices from z = 10): canvas x is world y and canvas y
// is world z, 8 canvas px to the mm, the plane at x = 10.
const PLANE_X = 10;

function makeSeries(): LoadedSeries {
  return {
    seriesUID: 'series-1',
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

const square = (z: number): ContourSlice => ({
  referencedSOPInstanceUID: `sop-${(z - 10) / 2}`,
  slicePosition: z,
  isClosed: true,
  points: new Float32Array([4.5, 4.5, z, 25.5, 4.5, z, 25.5, 25.5, z, 4.5, 25.5, z]),
});

function seed(options: { locked?: boolean; stage?: 'edit' | 'qa'; tool: string; withStructure?: boolean }) {
  useStructureStore.setState({
    structureSets: [
      {
        id: 'set-1',
        label: 'Set',
        referencedSeriesUID: 'series-1',
        version: 1,
        structures: [
          {
            id: 'a',
            name: 'A',
            type: 'OAR',
            color: [255, 0, 0],
            isLocked: options.locked ?? false,
            contours: [10, 12, 14, 16].map(square),
          },
        ],
      },
    ],
    activeStructureSetId: 'set-1',
    activeStructureId: options.withStructure === false ? null : 'a',
    dirtySeriesUIDs: [],
    repositoryDirtySeriesUIDs: [],
  });
  useUIStore.setState({ activeTool: options.tool as never, workflowStage: options.stage ?? 'edit', brushSizeMm: 3 });
}

const rect = () =>
  ({ left: 0, top: 0, width: 256, height: 256, right: 256, bottom: 256, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

function renderSagittal() {
  const viewportElement = document.createElement('div');
  Object.defineProperty(viewportElement, 'clientWidth', { value: 256, configurable: true });
  Object.defineProperty(viewportElement, 'clientHeight', { value: 256, configurable: true });
  viewportElement.getBoundingClientRect = rect;
  const canvas = document.createElement('canvas');
  canvas.getBoundingClientRect = rect;
  viewportElement.appendChild(canvas);
  const result = render(
    <ContourOverlay viewportId="viewport-sagittal" viewportElement={viewportElement} orientation="SAGITTAL" />
  );
  const svg = result.container.querySelector('svg') as SVGSVGElement;
  svg.getBoundingClientRect = rect;
  return { ...result, svg };
}

function pointer(svg: SVGSVGElement, type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number, y: number, init: PointerEventInit = {}) {
  const event = createEvent[type](svg, { button: 0, buttons: 1, ...init });
  Object.defineProperty(event, 'clientX', { value: x });
  Object.defineProperty(event, 'clientY', { value: y });
  Object.defineProperty(event, 'shiftKey', { value: init.shiftKey ?? false });
  Object.defineProperty(event, 'detail', { value: init.detail ?? 0 });
  fireEvent(svg, event);
}

const contoursOf = () => useStructureStore.getState().structureSets[0].structures[0].contours;
const onSlice = (z: number) => contoursOf().filter((c) => c.slicePosition === z);
const extent = (contour: ContourSlice, axis: 0 | 1) => {
  const values = Array.from(contour.points).filter((_, i) => i % 3 === axis);
  return [Math.min(...values), Math.max(...values)];
};

describe('ContourOverlay contour tools in the sagittal view', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    UndoRedoManager.clear();
    mocks.getViewport.mockReturnValue({
      canvasToWorld: ([x, y]: [number, number]) => [PLANE_X, x / 8, y / 8] as [number, number, number],
      worldToCanvas: ([, y, z]: [number, number, number]) => [y * 8, z * 8] as [number, number],
      getCamera: () => ({ focalPoint: [PLANE_X, 16, 13] as [number, number, number] }),
      getZoom: () => 1,
    });
    mocks.getRenderingEngine.mockReturnValue({ getViewport: mocks.getViewport });
    useVolumeStore.setState({ loadedSeries: [makeSeries()], activeSeriesUID: 'series-1', isLoading: false, loadError: null });
  });

  it('@links:SRS-051 @testing:T1 a brush click adds on the plane the view shows, centred at the click, with the circle of the brush size shown', () => {
    seed({ tool: 'brush' });
    const { svg } = renderSagittal();
    pointer(svg, 'pointerMove', 224, 96);
    // 3 mm across is a 1.5 mm radius, 12 px at 8 px per mm.
    expect(screen.getByTestId('brush-circle').getAttribute('r')).toBe('12');

    pointer(svg, 'pointerDown', 224, 96);
    pointer(svg, 'pointerUp', 224, 96);

    const added = onSlice(12).find((c) => extent(c, 1)[0] > 20 && extent(c, 0)[1] < 20)!;
    expect(added).toBeDefined();
    // A 1.5 mm sphere cuts three pixels across on the slice through its centre.
    expect(extent(added, 0)).toEqual([8.5, 11.5]);
    expect(extent(added, 1)).toEqual([26.5, 29.5]);
    expect(onSlice(10)).toHaveLength(1);
  });

  it('@links:SRS-051 @testing:T2 an eraser drag removes the swept sphere only and keeps the rest of the contour', () => {
    seed({ tool: 'eraser' });
    const { svg } = renderSagittal();

    pointer(svg, 'pointerDown', 120, 96);
    pointer(svg, 'pointerUp', 120, 96);

    expect(onSlice(12)).toHaveLength(2);
    expect(onSlice(10)).toHaveLength(1);
    expect(onSlice(14)).toHaveLength(1);
    const outer = onSlice(12).find((c) => extent(c, 0)[1] - extent(c, 0)[0] > 15)!;
    expect(extent(outer, 0)).toEqual([4.5, 25.5]);
  });

  it('@links:SRS-051 @testing:T6 a freehand outline drawn with Shift removes its area on the plane shown', () => {
    seed({ tool: 'freehand' });
    const { svg } = renderSagittal();
    const before = contoursOf();

    pointer(svg, 'pointerDown', 104, 88, { shiftKey: true });
    pointer(svg, 'pointerMove', 136, 88, { shiftKey: true });
    pointer(svg, 'pointerMove', 136, 104, { shiftKey: true });
    pointer(svg, 'pointerMove', 104, 104, { shiftKey: true });
    pointer(svg, 'pointerUp', 104, 104, { shiftKey: true });

    // The plane layer loses the outlined strip: the slice it crosses now has a hole.
    expect(onSlice(12)).toHaveLength(2);
    for (const z of [14, 16]) {
      expect(onSlice(z).map((c) => Array.from(c.points))).toEqual(
        before.filter((c) => c.slicePosition === z).map((c) => Array.from(c.points))
      );
    }
  });

  it('@links:SRS-051 @testing:T3 a freehand outline adds its area on the plane shown', () => {
    seed({ tool: 'freehand' });
    const { svg } = renderSagittal();

    pointer(svg, 'pointerDown', 212, 72);
    pointer(svg, 'pointerMove', 244, 72);
    pointer(svg, 'pointerMove', 244, 100);
    pointer(svg, 'pointerMove', 212, 100);
    pointer(svg, 'pointerUp', 212, 100);

    for (const z of [10, 12]) expect(onSlice(z)).toHaveLength(2);
    for (const z of [14, 16]) expect(onSlice(z)).toHaveLength(1);
    const strip = onSlice(12).find((c) => extent(c, 1)[0] > 26)!;
    expect(extent(strip, 0)).toEqual([9.5, 10.5]);
  });

  it('@links:SRS-051 @testing:T3 a polygon outline is saved with Enter', () => {
    seed({ tool: 'polygon' });
    const { svg } = renderSagittal();

    for (const [x, y] of [[212, 72], [244, 72], [244, 100], [212, 100]]) pointer(svg, 'pointerDown', x, y, { detail: 1 });
    act(() => {
      fireEvent.keyDown(window, { key: 'Enter' });
    });

    expect(onSlice(12)).toHaveLength(2);
  });

  it('@links:SRS-051 @testing:T4 says what is needed instead of drawing without a structure or with a locked one', () => {
    seed({ tool: 'brush', withStructure: false });
    const first = renderSagittal();
    pointer(first.svg, 'pointerDown', 224, 96);
    pointer(first.svg, 'pointerUp', 224, 96);
    expect(screen.getByText('Create or select a structure to draw.')).toBeTruthy();
    expect(contoursOf()).toHaveLength(4);
    first.unmount();

    seed({ tool: 'brush', locked: true });
    const second = renderSagittal();
    const before = contoursOf();
    pointer(second.svg, 'pointerDown', 224, 96);
    pointer(second.svg, 'pointerUp', 224, 96);
    expect(screen.getByText('Unlock the selected structure to draw.')).toBeTruthy();
    expect(contoursOf()).toBe(before);
  });

  it('@links:SRS-051 @testing:T4 says so when no series is loaded', () => {
    seed({ tool: 'brush' });
    useVolumeStore.setState({ loadedSeries: [], activeSeriesUID: null });
    const { svg } = renderSagittal();
    pointer(svg, 'pointerDown', 224, 96);
    pointer(svg, 'pointerUp', 224, 96);
    expect(screen.getByText('Load a series to draw.')).toBeTruthy();
  });

  it('@links:SRS-051 @testing:T5 a stroke in the QA stage changes nothing', () => {
    seed({ tool: 'brush', stage: 'qa' });
    const { svg } = renderSagittal();
    const before = contoursOf();
    pointer(svg, 'pointerDown', 224, 96);
    pointer(svg, 'pointerUp', 224, 96);
    expect(contoursOf()).toBe(before);
  });

  it('@links:SYS-004 @testing:T7 an edit in the sagittal view is in the structure every view reads, and one undo restores it', () => {
    seed({ tool: 'brush' });
    const { svg } = renderSagittal();
    const before = contoursOf();

    pointer(svg, 'pointerDown', 224, 96);
    pointer(svg, 'pointerUp', 224, 96);

    expect(contoursOf()).not.toBe(before);
    expect(onSlice(12)).toHaveLength(2);
    act(() => {
      UndoRedoManager.undo();
    });
    expect(contoursOf().map((c) => Array.from(c.points))).toEqual(before.map((c) => Array.from(c.points)));
  });

  it('@links:SYS-004 @testing:T8 slices the edit does not reach keep their contours point for point', () => {
    seed({ tool: 'brush' });
    const { svg } = renderSagittal();
    const before = contoursOf();

    pointer(svg, 'pointerDown', 224, 96);
    pointer(svg, 'pointerUp', 224, 96);

    for (const z of [10, 14, 16]) {
      expect(onSlice(z).map((c) => Array.from(c.points))).toEqual(
        before.filter((c) => c.slicePosition === z).map((c) => Array.from(c.points))
      );
    }
  });

  describe('Edit contour @links:SRS-052', () => {
    it('@testing:T1 shows each outline of the section as vertices', () => {
      seed({ tool: 'edit' });
      renderSagittal();
      expect(screen.getAllByTestId('plane-edit-handle')).toHaveLength(4);
    });

    it('@testing:T2 a moved vertex changes only the area between the old and the new outline, in one step', () => {
      seed({ tool: 'edit' });
      const { svg } = renderSagittal();
      const before = contoursOf();

      // The upper-right corner (y 25.5, z 17) one millimetre to the right.
      pointer(svg, 'pointerDown', 204, 136);
      pointer(svg, 'pointerMove', 212, 136);
      pointer(svg, 'pointerUp', 212, 136);

      for (const z of [10, 12]) {
        expect(Array.from(onSlice(z)[0].points)).toEqual(Array.from(before.find((c) => c.slicePosition === z)!.points));
      }
      expect(onSlice(14)[0].points.length).toBeGreaterThan(12);
      expect(onSlice(16)[0].points.length).toBeGreaterThan(12);
      act(() => {
        UndoRedoManager.undo();
      });
      expect(contoursOf().map((c) => Array.from(c.points))).toEqual(before.map((c) => Array.from(c.points)));
    });

    it('@testing:T3 inserts a vertex on a double-clicked edge and deletes one with Shift-click, each in one step', () => {
      seed({ tool: 'edit' });
      const { svg } = renderSagittal();
      const before = contoursOf();

      // Pull the right-hand edge out by one millimetre at its middle.
      fireEvent.doubleClick(svg, { clientX: 212, clientY: 96 });
      expect(onSlice(12)[0].points.length).toBeGreaterThan(12);
      expect(onSlice(14)[0].points.length).toBeGreaterThan(12);
      expect(Array.from(onSlice(10)[0].points)).toEqual(Array.from(before.find((c) => c.slicePosition === 10)!.points));
      act(() => {
        UndoRedoManager.undo();
      });
      expect(contoursOf().map((c) => Array.from(c.points))).toEqual(before.map((c) => Array.from(c.points)));

      // Delete the upper-right corner: the outline becomes a triangle, and every row loses area.
      pointer(svg, 'pointerDown', 204, 136, { shiftKey: true });
      for (const z of [10, 12, 14, 16]) expect(onSlice(z)[0].points.length).toBeGreaterThan(12);
      act(() => {
        UndoRedoManager.undo();
      });
      expect(contoursOf().map((c) => Array.from(c.points))).toEqual(before.map((c) => Array.from(c.points)));
    });

    it('@testing:T4 a vertex left where it was writes nothing', () => {
      seed({ tool: 'edit' });
      const { svg } = renderSagittal();
      const before = contoursOf();
      pointer(svg, 'pointerDown', 204, 136);
      pointer(svg, 'pointerUp', 204, 136);
      expect(contoursOf()).toBe(before);
    });

    it('@testing:T6 refuses a vertex dragged so that the outline crosses itself', () => {
      seed({ tool: 'edit' });
      const { svg } = renderSagittal();
      const before = contoursOf();

      // The lower-left corner (y 4.5, z 9) to the right of the upper-right corner.
      pointer(svg, 'pointerDown', 36, 72);
      pointer(svg, 'pointerMove', 248, 100);
      pointer(svg, 'pointerUp', 248, 100);

      expect(screen.getByText('That edit would make the outline cross itself or another outline.')).toBeTruthy();
      expect(contoursOf()).toBe(before);
    });
  });
});
