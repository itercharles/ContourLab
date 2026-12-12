import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useDoseStore } from '../../core/store/doseStore';
import { makeTestGrid } from '../../core/dose/testDoseGrid';
import DosePanel from './DosePanel';
import { linearDvh, seedStructures } from './doseTestState';

beforeEach(() => {
  seedStructures();
  act(() => {
    useDoseStore.getState().clear();
    useDoseStore.setState({ selectedStructureIds: [] });
  });
});

afterEach(() => act(() => useDoseStore.getState().clear()));

describe('DosePanel', () => {
  it('names a BEAM dose with its dose type, summation type and the warning @links:SRS-059 @testing:T5', () => {
    act(() => useDoseStore.getState().setGrid(makeTestGrid({ summationType: 'BEAM', dose: () => 2.5 })));
    render(<DosePanel />);
    const summary = screen.getByTestId('dose-summary').textContent ?? '';
    expect(summary).toContain('Gy');
    expect(summary).toContain('max 2.50 Gy');
    expect(summary).toContain('PHYSICAL');
    expect(summary).toContain('BEAM');
    expect(screen.getByTestId('dose-summation-warning').textContent).toContain('one beam');
  });

  it('shows why a dose was refused @links:SYS-024 @testing:T2', () => {
    act(() => useDoseStore.getState().setLoadError('The dose has a different frame of reference from the open image set, so it belongs to other images.'));
    render(<DosePanel />);
    expect(screen.getByTestId('dose-load-error').textContent).toContain('different frame of reference');
  });

  it('lists statistics per selected structure in Gy, or in percent of the reference dose, with the volume', () => {
    act(() => {
      useDoseStore.getState().setGrid(makeTestGrid());
      useDoseStore.getState().toggleStructure('ptv');
      useDoseStore.getState().setDvhEntry('ptv', linearDvh('ptv', 60, 12.5));
    });
    render(<DosePanel />);
    const row = () => screen.getByTestId('dvh-row').textContent ?? '';
    expect(row()).toContain('12.50 cm³');
    expect(row()).toContain('Max 60.00 Gy');
    expect(row()).toContain('D95 3.00 Gy');
    act(() => useDoseStore.getState().setReferenceDoseGy(50));
    expect(row()).toContain('Max 120.0% (60.00 Gy)');
    fireEvent.blur(screen.getByLabelText('V at (Gy)'), { target: { value: '30' } });
    expect(screen.getByTestId('dvh-vd').textContent).toContain('V30Gy');
  });

  it('marks a structure partly outside the grid as incomplete with the share outside @links:SYS-025 @testing:T3', () => {
    act(() => {
      useDoseStore.getState().setGrid(makeTestGrid());
      useDoseStore.getState().toggleStructure('cord');
      useDoseStore.getState().setDvhEntry('cord', linearDvh('cord', 40, 8, false));
    });
    render(<DosePanel />);
    expect(screen.getByTestId('dvh-incomplete').textContent).toContain('25.0% of the structure is outside the dose grid');
  });

  it('marks a row as recomputing while its result is recomputed @links:SRS-061 @testing:T4', () => {
    act(() => {
      useDoseStore.getState().setGrid(makeTestGrid());
      useDoseStore.getState().toggleStructure('ptv');
      useDoseStore.getState().setDvhEntry('ptv', linearDvh('ptv', 60, 12.5));
    });
    render(<DosePanel />);
    expect(screen.queryByTestId('dvh-recomputing')).toBeNull();
    act(() => useDoseStore.getState().setDvhEntry('ptv', { status: 'recomputing' }));
    expect(screen.getByTestId('dvh-recomputing').textContent).toContain('Recomputing');
  });

  it('selects structures for the DVH and sets the reference dose', () => {
    act(() => useDoseStore.getState().setGrid(makeTestGrid()));
    render(<DosePanel />);
    fireEvent.click(screen.getByLabelText('DVH for Cord'));
    expect(useDoseStore.getState().selectedStructureIds).toEqual(['cord']);
    fireEvent.blur(screen.getByLabelText('Reference (Gy)'), { target: { value: '60' } });
    expect(useDoseStore.getState().referenceDoseGy).toBe(60);
    fireEvent.change(screen.getByLabelText('Isodose levels (%)'), { target: { value: '100, 50' } });
    fireEvent.blur(screen.getByLabelText('Isodose levels (%)'));
    expect(useDoseStore.getState().isodoseLevels).toEqual([100, 50]);
  });

  it('renders nothing with no dose', () => {
    const { container } = render(<DosePanel />);
    expect(container.innerHTML).toBe('');
  });
});
