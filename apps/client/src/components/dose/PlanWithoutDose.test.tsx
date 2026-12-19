import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { parseRtplanMetadata } from '../../core/dose/rtplanSummary';
import { makeTestPlanMetadata } from '../../core/dose/testRtplan';
import { useDoseStore } from '../../core/store/doseStore';
import DosePanel from './DosePanel';

function plan() {
  const result = parseRtplanMetadata(makeTestPlanMetadata(), '1.2.3.for');
  if (!result.ok) throw new Error(result.reason);
  return result.plan;
}

afterEach(() => act(() => { useDoseStore.getState().clear(); useDoseStore.getState().unloadPlan(); }));

describe('a plan shown without a dose', () => {
  it('@links:SRS-071 @testing:T1 shows the plan in the dose panel and says it has no dose', () => {
    act(() => useDoseStore.getState().setPlanAlone({ status: 'loaded', plan: plan() }));
    render(<DosePanel />);
    expect(screen.getByTestId('plan-identity').textContent).toContain('PLAN1');
    expect(screen.getByTestId('plan-without-dose').textContent).toBe('Shown without a dose.');
    expect(screen.queryByTestId('dose-name')).toBeNull();
  });

  it('@links:SRS-071 @testing:T5 withholds the reference dose, with the reason, when no dose is loaded', () => {
    act(() => useDoseStore.getState().setPlanAlone({ status: 'loaded', plan: plan() }));
    render(<DosePanel />);
    expect((screen.getByRole('button', { name: /prescription as reference dose/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('plan-reference-withheld').textContent).toContain('No dose is loaded');
  });

  it('@links:SRS-071 @testing:T2 removes the plan, and the panel, with Unload plan', () => {
    act(() => useDoseStore.getState().setPlanAlone({ status: 'loaded', plan: plan() }));
    render(<DosePanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Unload plan' }));
    expect(useDoseStore.getState().plan).toBeNull();
    expect(screen.queryByTestId('dose-panel')).toBeNull();
  });
});
