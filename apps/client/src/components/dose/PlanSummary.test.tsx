import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { StructureSet } from '@contourlab/shared-types';
import { parseRtplanMetadata } from '../../core/dose/rtplanSummary';
import { makeTestGrid } from '../../core/dose/testDoseGrid';
import { makeTestPlanMetadata, type TestPlanOptions } from '../../core/dose/testRtplan';
import { useDoseStore } from '../../core/store/doseStore';
import { useStructureStore } from '../../core/store/structureStore';
import { useVolumeStore } from '../../core/store/volumeStore';
import DosePanel from './DosePanel';
import PlanStagePanel from './PlanStagePanel';
import { seedStructures } from './doseTestState';

function loadDoseWithPlan(planOptions: TestPlanOptions = {}, summationType = 'PLAN') {
  const result = parseRtplanMetadata(makeTestPlanMetadata(planOptions), '1.2.3.for');
  act(() => {
    useDoseStore.getState().setGrid(makeTestGrid({ summationType, referencedPlanSopInstanceUID: '1.2.3.plan' }));
    useDoseStore.getState().setPlan(result.ok ? { status: 'loaded', plan: result.plan } : { status: 'none', reason: result.reason });
  });
  render(<><DosePanel /><PlanStagePanel /></>);
  fireEvent.click(screen.getByRole('button', { name: 'Beams' }));
}

function setStructureSource(source: StructureSet['source']) {
  act(() => useStructureStore.setState((s) => ({ structureSets: s.structureSets.map((set) => ({ ...set, source })) })));
}

beforeEach(() => {
  seedStructures();
  act(() => useDoseStore.getState().clear());
});

afterEach(() => act(() => useDoseStore.getState().clear()));

describe('the plan in the dose panel and its beams in the Plan stage', () => {
  it('shows the plan identity, prescription, fractions and beams with MU per fraction', () => {
    loadDoseWithPlan();
    const summary = screen.getByTestId('plan-summary');
    expect(within(summary).getByTestId('plan-identity').textContent).toBe('PLAN1 · Prostate 60/20');
    expect(summary.textContent).toContain('Intent CURATIVE');
    expect(within(summary).getByTestId('plan-target').textContent).toContain('60.00 Gy');
    expect(within(summary).getByTestId('plan-fractions').textContent).toBe('Fraction group 1: 20 fractions');
    expect(within(summary).queryByTestId('plan-beam')).toBeNull();
    const table = screen.getByTestId('plan-beams');
    expect(table.textContent).toContain('MU/fx');
    const beams = within(table).getAllByTestId('plan-beam');
    expect(beams.map((row) => row.getAttribute('data-beam'))).toEqual(['G0', 'G90']);
    expect(beams[1].textContent).toContain('PHOTON 10 MV');
    expect(beams[1].textContent).toContain('120.5');
    expect(screen.queryByTestId('plan-status-warning')).toBeNull();
  });

  it('@links:SYS-027 @testing:T3 takes a target prescription as the reference dose and names it; typing another value removes the name', () => {
    loadDoseWithPlan();
    fireEvent.click(screen.getByRole('button', { name: 'Use PTV prescription as reference dose' }));
    expect(useDoseStore.getState().referenceDoseGy).toBe(60);
    expect(screen.getByTestId('reference-source').textContent).toBe('from PLAN1, PTV');
    const input = screen.getByLabelText('Reference (Gy)') as HTMLInputElement;
    expect(input.value).toBe('60');
    // Leaving the field unchanged keeps the source.
    fireEvent.blur(input);
    expect(screen.getByTestId('reference-source')).toBeTruthy();
    fireEvent.change(input, { target: { value: '58' } });
    fireEvent.blur(input);
    expect(useDoseStore.getState().referenceDoseGy).toBe(58);
    expect(screen.queryByTestId('reference-source')).toBeNull();
  });

  it('@links:SYS-027 @testing:T5 withholds the plan prescription as reference for a dose that does not cover the whole plan', () => {
    for (const summation of ['BEAM', 'FRACTION', 'MULTI_PLAN', '']) {
      loadDoseWithPlan({}, summation);
      const button = screen.getByRole('button', { name: 'Use PTV prescription as reference dose' }) as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      expect(screen.getByTestId('plan-reference-withheld').textContent).toContain(`(${summation || 'not stated'})`);
      document.body.innerHTML = '';
    }
    loadDoseWithPlan({}, 'PLAN');
    expect((screen.getByRole('button', { name: 'Use PTV prescription as reference dose' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByTestId('plan-reference-withheld')).toBeNull();
  });

  it('disables the action for a target without a prescription dose and shows the dose as absent', () => {
    loadDoseWithPlan({ targets: [{ number: 1, description: 'PTV' }], groups: [{ number: 1, beams: [{ number: 1 }, { number: 2, mu: 10 }] }] });
    expect(screen.getByTestId('plan-target').textContent).toContain('—');
    expect((screen.getByRole('button', { name: 'Use PTV prescription as reference dose' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByTestId('plan-beam')[0].textContent).toContain('—');
    expect(screen.getByTestId('plan-fraction-group').textContent).toContain('—');
  });

  it('@links:SRS-065 @testing:T3 warns about an unapproved or rejected plan, and shows why an RT Ion Plan is refused', () => {
    loadDoseWithPlan({ approvalStatus: 'UNAPPROVED' });
    expect(screen.getByTestId('plan-status-warning').textContent).toBe('Plan status: UNAPPROVED, not approved.');
    document.body.innerHTML = '';
    loadDoseWithPlan({ approvalStatus: 'REJECTED' });
    expect(screen.getByTestId('plan-status-warning').textContent).toBe('Plan status: REJECTED, not approved.');
    document.body.innerHTML = '';
    loadDoseWithPlan({ sopClassUID: '1.2.840.10008.5.1.4.1.1.481.8' });
    expect(screen.getByTestId('plan-none').textContent).toContain('RT Ion Plan');
    expect(screen.queryByTestId('plan-beam')).toBeNull();
  });

  it('@links:SRS-065 @testing:T4 says when the plan names another structure set than the one shown', () => {
    loadDoseWithPlan({ structureSetUID: '1.2.3.rs' });
    // The shown set is not from the repository.
    expect(screen.getByTestId('plan-structure-set-notice')).toBeTruthy();
    setStructureSource({ type: 'rtstruct', sopInstanceUID: '9.9.9.rs' });
    expect(screen.getByTestId('plan-structure-set-notice')).toBeTruthy();
    setStructureSource({ type: 'rtstruct', sopInstanceUID: '1.2.3.rs' });
    expect(screen.queryByTestId('plan-structure-set-notice')).toBeNull();
    document.body.innerHTML = '';
    // A plan that names no structure set gives no notice.
    setStructureSource(undefined);
    loadDoseWithPlan();
    expect(screen.queryByTestId('plan-structure-set-notice')).toBeNull();
  });

  it('@links:SRS-065 @testing:T5 shows each fraction group with its fractions and beams, and lets each target be the reference', () => {
    loadDoseWithPlan({
      targets: [{ number: 1, description: 'PTV High', doseGy: 66 }, { number: 2, description: 'PTV Low', doseGy: 54 }],
      groups: [
        { number: 1, fractions: 25, beams: [{ number: 1, mu: 100 }] },
        { number: 2, fractions: 5, beams: [{ number: 2, mu: 80 }] },
      ],
    });
    const groups = screen.getAllByTestId('plan-fraction-group');
    expect(groups).toHaveLength(2);
    expect(groups[0].textContent).toContain('Fraction group 1: 25 fractions');
    expect(within(groups[0]).getAllByTestId('plan-beam').map((r) => r.getAttribute('data-beam'))).toEqual(['G0']);
    expect(groups[1].textContent).toContain('Fraction group 2: 5 fractions');
    expect(within(groups[1]).getAllByTestId('plan-beam').map((r) => r.getAttribute('data-beam'))).toEqual(['G90']);
    expect(within(groups[1]).getByTestId('plan-beam').textContent).toContain('80.0');

    fireEvent.click(screen.getByRole('button', { name: 'Use PTV Low prescription as reference dose' }));
    expect(useDoseStore.getState().referenceDoseGy).toBe(54);
    expect(screen.getByTestId('reference-source').textContent).toBe('from PLAN1, PTV Low');
    fireEvent.click(screen.getByRole('button', { name: 'Use PTV High prescription as reference dose' }));
    expect(useDoseStore.getState().referenceDoseGy).toBe(66);
    expect(screen.getByTestId('reference-source').textContent).toBe('from PLAN1, PTV High');
  });

  it('@links:SRS-066 @testing:T5 lists why each beam is not drawn, next to that beam, and holds the beams toggle', () => {
    act(() => useVolumeStore.setState((st) => ({ ...st, loadedSeries: [{ seriesUID: 'series-a', series: { patientPosition: 'HFS' } } as never] })));
    loadDoseWithPlan({
      setups: [{ number: 1, position: 'HFS' }],
      beams: [
        { number: 1, name: 'G0', gantry: [0], couch: 0, isocenter: [0, 0, 0], setup: 1, deliveryType: 'TREATMENT' },
        { number: 2, name: 'G90', gantry: [90], couch: 0, setup: 1, deliveryType: 'TREATMENT' },
      ],
    });
    const [g0, g90] = screen.getAllByTestId('plan-beam');
    expect(within(g0).queryByTestId('plan-beam-not-drawn')).toBeNull();
    expect(within(g90).getByTestId('plan-beam-not-drawn').textContent).toBe('Not drawn: No isocenter in the plan.');
    const toggle = screen.getByLabelText('Show beams on the views') as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    fireEvent.click(toggle);
    expect(useDoseStore.getState().showBeams).toBe(false);
  });

  it('shows the reason when there is no plan, and nothing while no dose is loaded', () => {
    act(() => {
      useDoseStore.getState().setGrid(makeTestGrid());
      useDoseStore.getState().setPlan({ status: 'none', reason: 'The dose names no RT Plan.' });
    });
    render(<DosePanel />);
    expect(screen.getByTestId('plan-none').textContent).toBe('No plan: The dose names no RT Plan.');
    act(() => useDoseStore.getState().clear());
    expect(screen.queryByTestId('plan-summary')).toBeNull();
  });
});
