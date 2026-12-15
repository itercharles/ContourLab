import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseRtplanMetadata } from '../../core/dose/rtplanSummary';
import { makeTestGrid } from '../../core/dose/testDoseGrid';
import { makeTestPlanMetadata } from '../../core/dose/testRtplan';
import { useDoseStore } from '../../core/store/doseStore';
import { useVolumeStore, type LoadedSeries } from '../../core/store/volumeStore';
import BeamLayer from './BeamLayer';

type Vec3 = [number, number, number];

/** An axial view: canvas = (x - panX) * zoom + 100, (y - panY) * zoom + 100; slice at z. */
const view = { zoom: 2, panX: 0, panY: 0, z: 0 };

vi.mock('../../core/rendering/ViewportManager', () => ({
  ViewportManager: {
    getRenderingEngine: () => ({
      getViewport: () => ({
        worldToCanvas: ([x, y]: Vec3) => [(x - view.panX) * view.zoom + 100, (y - view.panY) * view.zoom + 100],
        getCamera: () => ({ focalPoint: [view.panX, view.panY, view.z], viewPlaneNormal: [0, 0, 1] }),
      }),
    }),
  },
}));

const ISO: Vec3 = [10, -5, 0];

function loadPlan() {
  const result = parseRtplanMetadata(
    makeTestPlanMetadata({
      setups: [{ number: 1, position: 'HFS' }],
      beams: [
        { number: 1, name: 'G90', gantry: [90], couch: 0, isocenter: ISO, setup: 1, deliveryType: 'TREATMENT' },
        { number: 2, name: 'Setup AP', gantry: [0], couch: 0, isocenter: ISO, setup: 1, deliveryType: 'SETUP' },
      ],
    }),
    '1.2.3.for'
  );
  if (!result.ok) throw new Error(result.reason);
  act(() => {
    useDoseStore.getState().setGrid(makeTestGrid({ referencedPlanSopInstanceUID: '1.2.3.plan' }));
    useDoseStore.getState().setPlan({ status: 'loaded', plan: result.plan });
  });
}

function viewport(): HTMLDivElement {
  const element = document.createElement('div');
  Object.defineProperty(element, 'clientWidth', { value: 200 });
  Object.defineProperty(element, 'clientHeight', { value: 200 });
  document.body.appendChild(element);
  return element;
}

function rerender(element: HTMLDivElement) {
  act(() => element.dispatchEvent(new Event('CORNERSTONE_CAMERA_MODIFIED')));
}

/** The y of the axis line where it crosses canvas x, from its two end points. */
function axisY(x: number): number {
  const line = screen.getByTestId('beam-axis');
  const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((name) => Number(line.getAttribute(name)));
  return y1 + ((x - x1) / (x2 - x1)) * (y2 - y1);
}

beforeEach(() => {
  Object.assign(view, { zoom: 2, panX: 0, panY: 0, z: 0 });
  useVolumeStore.setState({
    loadedSeries: [{
      seriesUID: 'series-a',
      volume: { dimensions: [10, 10, 10], spacing: [1, 1, 3], origin: [0, 0, 0], directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1] },
      series: { patientPosition: 'HFS' },
    } as unknown as LoadedSeries],
    activeSeriesUID: 'series-a',
  });
  loadPlan();
});

afterEach(() => act(() => useDoseStore.getState().clear()));

describe('BeamLayer', () => {
  it('draws the treatment beam solid through its isocenter on the isocenter slice, labelled on the entry side, and not the setup beam', () => {
    const element = viewport();
    render(<BeamLayer viewportId="axial" viewportElement={element} label="AXIAL" />);
    const axes = screen.getAllByTestId('beam-axis');
    expect(axes.map((a) => a.getAttribute('data-beam'))).toEqual(['G90']);
    expect(axes[0].getAttribute('data-in-plane')).toBe('true');
    expect(axes[0].getAttribute('stroke-dasharray')).toBeNull();
    // HFS gantry 90 enters from the patient's left (+x), which this view draws at larger canvas x.
    const label = screen.getByTestId('beam-label');
    expect(Number(label.getAttribute('x'))).toBeGreaterThan(100 + ISO[0] * 2);
    expect(axisY(100 + ISO[0] * 2)).toBeCloseTo(100 + ISO[1] * 2, 6);
  });

  it('@links:SRS-066 @testing:T3 stays on the isocenter after a pan, a zoom and a slice change', () => {
    const element = viewport();
    render(<BeamLayer viewportId="axial" viewportElement={element} label="AXIAL" />);
    Object.assign(view, { panX: 7, panY: -3, zoom: 3.5, z: 1 });
    rerender(element);
    const isoX = (ISO[0] - view.panX) * view.zoom + 100;
    const isoY = (ISO[1] - view.panY) * view.zoom + 100;
    expect(axisY(isoX)).toBeCloseTo(isoY, 6);
    // z = 1 is within half the 3 mm slice spacing of the isocenter, so still solid.
    expect(screen.getByTestId('beam-axis').getAttribute('data-in-plane')).toBe('true');
    view.z = 2;
    rerender(element);
    expect(screen.getByTestId('beam-axis').getAttribute('data-in-plane')).toBe('false');
    expect(screen.getByTestId('beam-axis').getAttribute('stroke-dasharray')).toBe('6 4');
  });

  it('@links:SRS-066 @testing:T4 removes the beams when the dose is unloaded or another dose is loaded', () => {
    const element = viewport();
    render(<BeamLayer viewportId="axial" viewportElement={element} label="AXIAL" />);
    expect(screen.getAllByTestId('beam-axis')).toHaveLength(1);
    act(() => useDoseStore.getState().clear());
    expect(screen.queryByTestId('beam-axis')).toBeNull();
    loadPlan();
    expect(screen.getAllByTestId('beam-axis')).toHaveLength(1);
    act(() => useDoseStore.getState().setGrid(makeTestGrid({ sopInstanceUID: 'other' })));
    expect(screen.queryByTestId('beam-axis')).toBeNull();
  });

  it('@links:SYS-028 @testing:T5 hides the beams and shows them again', () => {
    const element = viewport();
    render(<BeamLayer viewportId="axial" viewportElement={element} label="AXIAL" />);
    act(() => useDoseStore.getState().setShowBeams(false));
    expect(screen.queryByTestId('beam-layer')).toBeNull();
    act(() => useDoseStore.getState().setShowBeams(true));
    expect(screen.getAllByTestId('beam-axis')).toHaveLength(1);
  });

  it('draws nothing for an image set in another patient position', () => {
    useVolumeStore.setState((s) => ({ loadedSeries: s.loadedSeries.map((series) => ({ ...series, series: { ...series.series, patientPosition: 'FFS' } })) }));
    const element = viewport();
    render(<BeamLayer viewportId="axial" viewportElement={element} label="AXIAL" />);
    expect(screen.queryByTestId('beam-layer')).toBeNull();
  });
});
