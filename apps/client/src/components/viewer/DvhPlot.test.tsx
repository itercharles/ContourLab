import { act, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDoseStore } from '../../core/store/doseStore';
import { combineDoses } from '../../core/dose/doseCombine';
import { makeTestGrid } from '../../core/dose/testDoseGrid';
import { linearDvh, seedStructures } from '../dose/doseTestState';
import FourthViewport from './FourthViewport';

vi.mock('./ThreeDViewport', () => ({ default: () => <div data-testid="three-d" /> }));

function loadWithCurves() {
  act(() => {
    useDoseStore.getState().setGrid(makeTestGrid({ dose: () => 60 }));
    useDoseStore.getState().toggleStructure('ptv');
    useDoseStore.getState().toggleStructure('cord');
    useDoseStore.getState().setDvhEntry('ptv', linearDvh('ptv', 60, 20));
    useDoseStore.getState().setDvhEntry('cord', linearDvh('cord', 40, 5, false));
    useDoseStore.getState().setFourthViewMode('dvh');
  });
}

beforeEach(() => {
  seedStructures();
  act(() => {
    useDoseStore.getState().clear();
    useDoseStore.setState({ selectedStructureIds: [], volumeUnit: 'percent' });
  });
});

afterEach(() => act(() => useDoseStore.getState().clear()));

describe('DVH plot', () => {
  it('offers 3D and DVH with a dose loaded, and only 3D without one @links:SRS-062 @testing:T1', () => {
    render(<FourthViewport />);
    expect(screen.getByTestId('three-d')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'DVH' })).toBeNull();
    act(() => useDoseStore.getState().setGrid(makeTestGrid()));
    fireEvent.click(screen.getByRole('button', { name: 'DVH' }));
    expect(screen.getByTestId('dvh-plot')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    expect(screen.queryByTestId('dvh-plot')).toBeNull();
    act(() => useDoseStore.getState().setFourthViewMode('dvh'));
    act(() => useDoseStore.getState().clear());
    expect(screen.queryByTestId('dvh-plot')).toBeNull();
    expect(screen.queryByRole('button', { name: 'DVH' })).toBeNull();
  });

  it('draws a curve per selected structure in its colour, axes in the chosen units @links:SRS-062 @testing:T2', () => {
    loadWithCurves();
    render(<FourthViewport />);
    const curves = screen.getAllByTestId('dvh-curve');
    expect(curves.map((c) => [c.getAttribute('data-structure'), c.getAttribute('stroke')])).toEqual([['PTV', 'rgb(255, 0, 0)'], ['Cord', 'rgb(0, 200, 0)']]);
    expect(screen.getByTestId('dvh-dose-axis').textContent).toBe('Dose (Gy)');
    expect(screen.getByTestId('dvh-volume-axis').textContent).toContain('Volume (%)');
    act(() => useDoseStore.getState().setReferenceDoseGy(50));
    expect(screen.getByTestId('dvh-dose-axis').textContent).toBe('Dose (% of 50.00 Gy)');
    fireEvent.click(screen.getByRole('button', { name: 'cm³' }));
    expect(screen.getByTestId('dvh-volume-axis').textContent).toContain('Volume (cm³)');
  });

  it('shows the structure, dose and volume of the nearest point under the pointer @links:SRS-062 @testing:T3', () => {
    loadWithCurves();
    render(<FourthViewport />);
    const svg = screen.getByRole('img', { name: 'Dose-volume histogram' });
    // Plot box: x 44..388 for 0..60 Gy, y 12..268 for 100..0%. PTV at 30 Gy has 50% → (216, 140).
    // jsdom's PointerEvent drops clientX/clientY, so set them on the event.
    const event = createEvent.pointerMove(svg);
    Object.defineProperty(event, 'clientX', { value: 216 });
    Object.defineProperty(event, 'clientY', { value: 140 });
    fireEvent(svg, event);
    expect(screen.getByTestId('dvh-hover').textContent).toBe('PTV: 30.00 Gy, 50.0%');
  });

  it('dashes an incomplete structure and names it incomplete in the legend @links:SRS-062 @testing:T4', () => {
    loadWithCurves();
    render(<FourthViewport />);
    const [ptv, cord] = screen.getAllByTestId('dvh-curve');
    expect(ptv.getAttribute('stroke-dasharray')).toBeNull();
    expect(cord.getAttribute('stroke-dasharray')).toBe('5 3');
    const legend = screen.getAllByTestId('dvh-legend-entry').map((e) => e.textContent);
    expect(legend).toEqual(['PTV', 'Cord (incomplete)']);
  });
});

describe('DVH plot, a difference', () => {
  it('@links:SYS-029 @testing:T5 says a DVH is not available for a difference instead of drawing curves', () => {
    const first = makeTestGrid({ sopInstanceUID: 'a', dose: () => 2 });
    const second = makeTestGrid({ sopInstanceUID: 'b', dose: () => 3 });
    const result = combineDoses(first, second, 'difference');
    if (!result.ok) throw new Error(result.reason);
    act(() => {
      useDoseStore.getState().setGrid(first);
      useDoseStore.getState().setSecond(second, 's');
      useDoseStore.getState().showDose('difference', result.grid);
      useDoseStore.getState().setFourthViewMode('dvh');
    });
    render(<FourthViewport />);
    expect(screen.getByTestId('dvh-not-available').textContent).toContain('not available for a difference');
    expect(screen.queryByTestId('dvh-plot')).toBeNull();
  });
});
