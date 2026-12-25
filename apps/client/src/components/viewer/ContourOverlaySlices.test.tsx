import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import type { ContourSlice } from '@contourlab/shared-types';
import ContourOverlay from './ContourOverlay';
import { useAxialSliceStore } from '../../core/store/axialSliceStore';
import { useStructureStore } from '../../core/store/structureStore';
import { useUIStore } from '../../core/store/uiStore';
import { useVolumeStore, type LoadedSeries } from '../../core/store/volumeStore';

const mocks = vi.hoisted(() => ({ getRenderingEngine: vi.fn() }));
vi.mock('../../core/rendering/ViewportManager', () => ({ ViewportManager: { getRenderingEngine: mocks.getRenderingEngine } }));
vi.mock('../../core/debug/clientDebugLog', () => ({ logClientDebug: vi.fn() }));

let z = 0;
const element = document.createElement('div');

function open(positions: number[], spacing: number, contours: ContourSlice[] = []) {
  const series = {
    seriesUID: 's',
    volume: {
      seriesUID: 's', dimensions: [32, 32, 8], spacing: [1, 1, spacing], origin: [0, 0, 0],
      directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1], pixelData: new Float32Array(0),
    },
    series: { instances: positions.map((position, i) => ({ sopInstanceUID: `sop-${i}`, instanceNumber: i + 1, imagePositionZ: position })) },
  } as unknown as LoadedSeries;
  useVolumeStore.setState({ loadedSeries: [series], activeSeriesUID: 's', isLoading: false, loadError: null });
  useStructureStore.setState({
    structureSets: [{
      id: 'set', label: 'Set', referencedSeriesUID: 's', version: 1,
      structures: [{ id: 'roi', name: 'GTV', type: 'GTV', color: [255, 0, 0], contours, isVisible: true, isLocked: false, volume_cc: 0 }],
    }],
    activeStructureSetId: 'set', activeStructureId: 'roi',
  });
  return render(<ContourOverlay viewportId="viewport-axial" viewportElement={element} orientation="AXIAL" />).container;
}

function scrollTo(position: number) {
  z = position;
  act(() => { element.dispatchEvent(new Event('CORNERSTONE_IMAGE_RENDERED')); });
}

beforeEach(() => {
  z = 0;
  mocks.getRenderingEngine.mockReturnValue({
    getViewport: () => ({
      canvasToWorld: ([x, y]: [number, number]) => [x, y, z],
      worldToCanvas: ([x, y]: number[]) => [x, y],
      getCamera: () => ({ focalPoint: [16, 16, z] }),
      getZoom: () => 1,
    }),
  });
  useUIStore.setState({ activeTool: 'pointer', workflowStage: 'edit', activeViewport: null, maximizedViewport: null });
});

describe('the image slice of the axial view @links:SRS-012', () => {
  it('is the slice whose image the plane shows, also half-way between two slices @testing:T5', () => {
    open([0, 2.5, 7.5, 12.5], 2.5);
    const shown = [0, 2.5, 5, 5.0000001, 7.5, 10, 10.0000001, 12.5].map((position) => {
      scrollTo(position);
      return useAxialSliceStore.getState().current?.slicePosition;
    });
    expect(shown).toEqual([0, 2.5, 2.5, 2.5, 7.5, 7.5, 7.5, 12.5]);
  });

  it('shows a contour without an image reference on its own slice only when slices are thinner than 1 mm @testing:T6', () => {
    const contour = { referencedSOPInstanceUID: '', slicePosition: 1, isClosed: true, points: new Float32Array([4, 4, 1, 9, 4, 1, 9, 9, 1]) };
    const container = open([0, 0.5, 1, 1.5, 2], 0.5, [contour]);
    const drawn = [0, 0.5, 1, 1.5, 2].map((position) => {
      scrollTo(position);
      return [...container.querySelectorAll('path')].some((path) => path.getAttribute('d')?.includes('9 9'));
    });
    expect(drawn).toEqual([false, false, true, false, false]);
  });
});
