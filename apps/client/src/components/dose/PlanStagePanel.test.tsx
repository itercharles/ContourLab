import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { combineDoses } from '../../core/dose/doseCombine';
import { makeTestGrid } from '../../core/dose/testDoseGrid';
import { testBeam } from '../../core/dose/testBeam';
import { useDoseStore } from '../../core/store/doseStore';
import { useUIStore } from '../../core/store/uiStore';
import WorkspaceLayout from '../layout/WorkspaceLayout';
import { linearDvh, seedStructures, setVisible } from './doseTestState';
import PlanStagePanel from './PlanStagePanel';

vi.mock('../viewer/Toolbar', () => ({ default: () => null }));
vi.mock('../viewer/ToolRail', () => ({ default: () => null }));
vi.mock('../viewer/ImageViewer', () => ({ default: () => <div data-testid="views" /> }));
vi.mock('../layout/LeftSidebar', () => ({ default: () => null }));
vi.mock('../layout/StatusBar', () => ({ default: () => null }));
vi.mock('../structures/StructurePanel', () => ({ default: () => <div data-testid="structure-list" /> }));

const plan = {
  sopInstanceUID: 'plan', label: 'P', name: '', intent: '', approvalStatus: '', frameOfReferenceUID: null, referencedStructureSetSopInstanceUID: null,
  targets: [], fractionGroups: [], beams: [testBeam({ name: 'AP' })],
};
const pressed = () => within(screen.getByRole('group', { name: 'Plan evaluation views' })).getAllByRole('button').find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent;
const missing = () => screen.getByTestId('plan-stage-missing').textContent;
const tab = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  seedStructures();
  act(() => {
    useDoseStore.getState().clear();
    useDoseStore.getState().unloadPlan();
    useDoseStore.setState({ dvhDoseUnit: 'percent', volumeUnit: 'percent', vdQueryGy: null, goals: [], dvhCursor: { gy: null, structureId: null } });
  });
});

afterEach(() => act(() => { useDoseStore.getState().clear(); useDoseStore.getState().unloadPlan(); useUIStore.getState().setWorkflowStage('edit'); }));

function loadPtv() {
  act(() => {
    useDoseStore.getState().setGrid(makeTestGrid());
    setVisible('cord', false);
    useDoseStore.getState().setDvhEntry('ptv', linearDvh('ptv', 60, 12.5));
  });
}

describe('Plan stage @links:SRS-078', () => {
  it('@testing:T1 shows the evaluation below the views in the Plan stage only, with the structures and the dose settings beside them', () => {
    loadPtv();
    render(<WorkspaceLayout />);
    for (const stage of ['edit', 'qa'] as const) {
      act(() => useUIStore.getState().setWorkflowStage(stage));
      expect(screen.queryByTestId('plan-stage'), stage).toBeNull();
      expect(screen.queryByTestId('clinical-goals'), stage).toBeNull();
      expect(screen.queryByTestId('dvh-view-table'), stage).toBeNull();
    }
    act(() => useUIStore.getState().setWorkflowStage('plan'));
    expect(screen.getByTestId('views').nextElementSibling).toBe(screen.getByTestId('plan-stage'));
    expect(screen.getByTestId('structure-list')).toBeTruthy();
    expect(within(screen.getByTestId('dose-panel')).getByLabelText('Reference (Gy)')).toBeTruthy();
  });

  it('@testing:T2 shows statistics beside goals, and beams beside their steps', () => {
    loadPtv();
    act(() => useDoseStore.getState().setPlan({ status: 'loaded', plan }));
    render(<PlanStagePanel />);
    expect(screen.getByTestId('dvh-view-table')).toBeTruthy();
    expect(screen.getByTestId('clinical-goals')).toBeTruthy();
    tab('Beams');
    expect(screen.queryByTestId('clinical-goals')).toBeNull();
    expect(screen.getByTestId('plan-beam').getAttribute('data-beam')).toBe('AP');
    expect(screen.getByTestId('beam-steps').textContent).toContain('Segments · AP');
  });

  it('@testing:T3 opens on what is loaded and keeps the tab chosen', () => {
    act(() => useDoseStore.getState().setPlanAlone({ status: 'loaded', plan }));
    render(<PlanStagePanel />);
    expect(pressed()).toBe('Beams');
    loadPtv();
    expect(pressed()).toBe('Evaluation');
    tab('Beams');
    act(() => useDoseStore.getState().clear());
    loadPtv();
    expect(pressed()).toBe('Beams');
  });

  it('@testing:T4 says what is missing without a dose or a plan, and for a difference', () => {
    render(<PlanStagePanel />);
    expect(missing()).toContain('need a dose');
    tab('Beams');
    expect(missing()).toContain('No plan to show');
    tab('Evaluation');
    const [a, b] = [2, 3].map((gy) => makeTestGrid({ sopInstanceUID: `d${gy}`, dose: () => gy }));
    const result = combineDoses(a, b, 'difference');
    if (!result.ok) throw new Error(result.reason);
    act(() => {
      useDoseStore.getState().setGrid(a);
      useDoseStore.getState().setSecond(b, 's');
      useDoseStore.getState().showDose('difference', result.grid);
    });
    expect(missing()).toContain('not a dose');
    expect(screen.queryByTestId('dvh-view-table')).toBeNull();
    expect(screen.queryByTestId('clinical-goals')).toBeNull();
  });
});

describe('the statistics table', () => {
  const rows = () => screen.queryAllByTestId('dvh-view-row');
  const stat = (name: string) => rows()[0].querySelector(`[data-stat="${name}"]`)?.textContent;

  it('gives the statistics in Gy, or in percent of the reference dose, with the volume and the volume at a dose entered', () => {
    loadPtv();
    render(<PlanStagePanel />);
    expect(rows()[0].textContent).toContain('12.50');
    expect([stat('Max'), stat('D95')]).toEqual(['60.00', '3.00']);
    act(() => useDoseStore.getState().setReferenceDoseGy(50));
    expect(stat('Max')).toBe('120.0');
    expect(screen.getByTestId('dvh-view-table').textContent).toContain('Max (%)');
    fireEvent.blur(screen.getByLabelText('V at (Gy)'), { target: { value: '30' } });
    expect(screen.getByTestId('dvh-read').textContent).toBe('66.7%');
    fireEvent.blur(screen.getByLabelText('V at (Gy)'), { target: { value: '' } });
    expect(screen.getByTestId('dvh-read').textContent).toBe('–');
  });

  it('marks a structure partly outside the grid as incomplete with the share outside @links:SYS-025 @testing:T3', () => {
    act(() => {
      useDoseStore.getState().setGrid(makeTestGrid());
      setVisible('ptv', false);
      useDoseStore.getState().setDvhEntry('cord', linearDvh('cord', 40, 8, false));
    });
    render(<PlanStagePanel />);
    expect(screen.getByTestId('dvh-incomplete').textContent).toBe('incomplete, 25.0% outside the dose');
  });

  it('marks a row as recomputing while its result is recomputed @links:SRS-061 @testing:T4', () => {
    loadPtv();
    render(<PlanStagePanel />);
    expect(screen.queryByTestId('dvh-recomputing')).toBeNull();
    act(() => useDoseStore.getState().setDvhEntry('ptv', { status: 'recomputing' }));
    expect(screen.getByTestId('dvh-recomputing').textContent).toContain('Recomputing');
  });

  it('lists the structures shown in the structure list, with no choice of its own @links:SRS-061 @testing:T5', () => {
    act(() => useDoseStore.getState().setGrid(makeTestGrid()));
    render(<PlanStagePanel />);
    const listed = () => rows().map((row) => row.getAttribute('data-structure'));
    expect(listed()).toEqual(['PTV', 'Cord']);
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    act(() => setVisible('ptv', false));
    expect(listed()).toEqual(['Cord']);
  });
});
