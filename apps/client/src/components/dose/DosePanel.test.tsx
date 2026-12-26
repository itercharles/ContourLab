import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useDoseStore } from '../../core/store/doseStore';
import { makeTestGrid } from '../../core/dose/testDoseGrid';
import { combineDoses } from '../../core/dose/doseCombine';
import DosePanel from './DosePanel';
import { linearDvh, seedStructures, setVisible } from './doseTestState';

beforeEach(() => {
  seedStructures();
  act(() => useDoseStore.getState().clear());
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

  it('lists statistics per structure shown in Gy, or in percent of the reference dose, with the volume', () => {
    act(() => {
      useDoseStore.getState().setGrid(makeTestGrid());
      setVisible('cord', false);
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
      setVisible('ptv', false);
      useDoseStore.getState().setDvhEntry('cord', linearDvh('cord', 40, 8, false));
    });
    render(<DosePanel />);
    expect(screen.getByTestId('dvh-incomplete').textContent).toContain('25.0% of the structure is outside the dose grid');
  });

  it('marks a row as recomputing while its result is recomputed @links:SRS-061 @testing:T4', () => {
    act(() => {
      useDoseStore.getState().setGrid(makeTestGrid());
      setVisible('cord', false);
      useDoseStore.getState().setDvhEntry('ptv', linearDvh('ptv', 60, 12.5));
    });
    render(<DosePanel />);
    expect(screen.queryByTestId('dvh-recomputing')).toBeNull();
    act(() => useDoseStore.getState().setDvhEntry('ptv', { status: 'recomputing' }));
    expect(screen.getByTestId('dvh-recomputing').textContent).toContain('Recomputing');
  });

  it('lists the structures shown in the structure list, with no choice of its own, and sets the reference dose @links:SRS-061 @testing:T5', () => {
    act(() => useDoseStore.getState().setGrid(makeTestGrid()));
    render(<DosePanel />);
    const listed = () => screen.queryAllByTestId('dvh-row').map((row) => row.getAttribute('data-structure'));
    expect(listed()).toEqual(['PTV', 'Cord']);
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    act(() => setVisible('ptv', false));
    expect(listed()).toEqual(['Cord']);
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

function twoDoses(plans: [string | null, string | null] = [null, null], summationType = 'PLAN') {
  const first = makeTestGrid({ dimensions: [8, 8, 4], dose: () => 2, sopInstanceUID: 'first', description: 'Plan A', summationType, referencedPlanSopInstanceUID: plans[0] });
  const second = makeTestGrid({ dimensions: [8, 8, 4], dose: () => 3, sopInstanceUID: 'second', description: 'Boost B', summationType, referencedPlanSopInstanceUID: plans[1] });
  act(() => {
    useDoseStore.getState().setGrid(first);
    useDoseStore.getState().setSecond(second, 'study');
  });
  const combined = (operation: 'sum' | 'difference') => {
    const result = combineDoses(first, second, operation);
    if (!result.ok) throw new Error(result.reason);
    return result.grid;
  };
  return { first, second, combined };
}

describe('DosePanel, two doses', () => {
  it('@links:SRS-069 @testing:T5 shows a range of differences that rounds to zero without a sign', () => {
    const { combined } = twoDoses();
    const grid = { ...combined('difference'), minDoseGy: -0.0001, maxDoseGy: 0.0049 };
    act(() => useDoseStore.getState().showDose('difference', grid));
    render(<DosePanel />);
    expect(screen.getByTestId('dose-summary').textContent).toContain('Gy · 0.00 Gy to 0.00 Gy ·');
    act(() => useDoseStore.getState().showDose('difference', { ...grid, minDoseGy: -0.0051, maxDoseGy: 0.0051 }));
    expect(screen.getByTestId('dose-summary').textContent).toContain('Gy · −0.01 Gy to +0.01 Gy ·');
  });

  it('@links:SRS-069 @testing:T1 names the dose still drawn while a sum is made, and the sum only when it is drawn', () => {
    const { combined } = twoDoses();
    render(<DosePanel />);
    expect(screen.getByTestId('dose-name').textContent).toBe('Plan A');
    act(() => useDoseStore.getState().setCombination({ status: 'combining', view: 'sum' }));
    expect(screen.getByTestId('dose-name').textContent).toBe('Plan A');
    expect(screen.getByTestId('dose-combining')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sum' }).getAttribute('aria-pressed')).toBe('true');
    act(() => useDoseStore.getState().showDose('sum', combined('sum')));
    expect(screen.getByTestId('dose-name').textContent).toBe('Sum of Plan A and Boost B');
    expect(screen.getByTestId('dose-summary').textContent).toContain('PHYSICAL');
    expect(screen.getByTestId('dose-summary').textContent).toContain('PLAN');
    expect(screen.queryByTestId('dose-combining')).toBeNull();
  });

  it('@links:SYS-029 @testing:T7 a sum of two doses naming the same plan carries the double-counting warning beside its name', () => {
    const same = twoDoses(['plan', 'plan']);
    render(<DosePanel />);
    expect(screen.queryByTestId('dose-double-count-warning')).toBeNull();
    act(() => useDoseStore.getState().showDose('sum', same.combined('sum')));
    expect(screen.getByTestId('dose-double-count-warning').textContent).toContain('twice');
    expect(screen.queryByTestId('dose-summation-warning')).toBeNull();
    const other = twoDoses(['plan-a', 'plan-b']);
    act(() => useDoseStore.getState().showDose('sum', other.combined('sum')));
    expect(screen.queryByTestId('dose-double-count-warning')).toBeNull();
  });

  it('@links:SYS-029 @testing:T5 a difference offers no reference, isodose levels, DVH, statistics or goals, and says why', () => {
    const { combined } = twoDoses();
    act(() => useDoseStore.getState().showDose('difference', combined('difference')));
    render(<DosePanel />);
    expect(screen.getByTestId('dose-name').textContent).toBe('Boost B minus Plan A');
    expect(screen.getByTestId('dose-summary').textContent).toContain('+1.00 Gy');
    expect(screen.getByTestId('difference-not-available').textContent).toContain('not available');
    expect(screen.queryByLabelText('Reference (Gy)')).toBeNull();
    expect(screen.queryByLabelText('Isodose levels (%)')).toBeNull();
    expect(screen.queryByTestId('dvh-table')).toBeNull();
    expect(screen.queryByTestId('dvh-row')).toBeNull();
    expect(screen.getByLabelText('Threshold (% of largest)')).toBeTruthy();
  });

  it('@links:SYS-029 @testing:T6 a sum shows no plan, with the reason', () => {
    const { combined } = twoDoses();
    act(() => useDoseStore.getState().showDose('sum', combined('sum')));
    render(<DosePanel />);
    expect(screen.getByTestId('plan-none').textContent).toContain('no single plan');
  });

  it('@links:SRS-067 @testing:T1 offers the choice of dose only with a second dose, and shows why a second dose or a combination was refused', () => {
    act(() => useDoseStore.getState().setGrid(makeTestGrid({ description: 'Plan A' })));
    render(<DosePanel />);
    expect((screen.getByRole('button', { name: 'Sum' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'First' }) as HTMLButtonElement).disabled).toBe(false);
    act(() => useDoseStore.getState().setSecondError('The dose is in relative units.'));
    expect(screen.getByTestId('second-dose-error').textContent).toContain('relative units');
    act(() => useDoseStore.getState().setCombination({ status: 'failed', reason: 'The doses have no voxel in common.' }));
    expect(screen.getByTestId('dose-combination-error').textContent).toContain('no voxel in common');
  });
});
