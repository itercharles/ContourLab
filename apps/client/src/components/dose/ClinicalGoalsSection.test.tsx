import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClinicalGoal, Structure, StructureSet } from '@contourlab/shared-types';
import { useDoseStore } from '../../core/store/doseStore';
import { useStructureStore } from '../../core/store/structureStore';
import { makeTestGrid } from '../../core/dose/testDoseGrid';
import { MemoryStorage } from '../../core/dose/testMemoryStorage';
import ClinicalGoalsSection from './ClinicalGoalsSection';
import { linearDvh, seedStructures } from './doseTestState';

const cordMax: ClinicalGoal = { id: 'g1', structureName: 'Cord', kind: 'max', comparison: 'at-most', limit: { value: 45, unit: 'Gy' } };
const ptvMax: ClinicalGoal = { id: 'g2', structureName: 'PTV', kind: 'max', comparison: 'at-most', limit: { value: 50, unit: 'Gy' } };

beforeEach(() => {
  vi.stubGlobal('localStorage', new MemoryStorage());
  seedStructures();
  act(() => {
    useDoseStore.getState().clear();
    useDoseStore.setState({ selectedStructureIds: [], goals: [], dvh: {} });
    useDoseStore.getState().setGrid(makeTestGrid());
  });
});

afterEach(() => {
  act(() => useDoseStore.getState().clear());
  vi.unstubAllGlobals();
});

const rows = () => screen.queryAllByTestId('goal-row').map((row) => row.textContent ?? '');

function saveAs(name: string) {
  fireEvent.change(screen.getByLabelText('Protocol name'), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'Save as' }));
}

function choose(name: string) {
  fireEvent.change(screen.getByLabelText('Protocol'), { target: { value: name } });
}

describe('ClinicalGoalsSection', () => {
  it('adds a goal from the form and states each verdict in words @links:SRS-063 @testing:T5', () => {
    act(() => {
      useDoseStore.getState().setDvhEntry('cord', linearDvh('cord', 40, 8));
      useDoseStore.getState().setDvhEntry('ptv', linearDvh('ptv', 60, 12));
    });
    render(<ClinicalGoalsSection />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add goal' }));
    fireEvent.change(screen.getByLabelText('Goal structure'), { target: { value: 'Cord' } });
    fireEvent.change(screen.getByLabelText('Goal type'), { target: { value: 'max' } });
    fireEvent.change(screen.getByLabelText('Goal comparison'), { target: { value: 'at-most' } });
    fireEvent.change(screen.getByLabelText('Goal limit'), { target: { value: '45' } });
    fireEvent.change(screen.getByLabelText('Goal limit unit'), { target: { value: 'Gy' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save goal' }));
    act(() => {
      useDoseStore.getState().addGoal(ptvMax);
      useDoseStore.getState().addGoal({ ...ptvMax, id: 'g3', structureName: 'Bladder' });
      useDoseStore.getState().addGoal({ ...ptvMax, id: 'g4', limit: { value: 90, unit: 'percent' } });
    });
    expect(rows()[0]).toContain('Dmax ≤ 45 Gy');
    expect(rows()[0]).toContain('40.00 Gy');
    expect(rows()[0]).toContain('Pass');
    expect(rows()[1]).toContain('60.00 Gy');
    expect(rows()[1]).toContain('Fail');
    expect(rows()[2]).toContain('Not evaluated: No structure named "Bladder"');
    expect(rows()[3]).toContain('Not evaluated: Set a reference dose');
    act(() => useDoseStore.getState().setDvhEntry('cord', { status: 'recomputing' }));
    expect(rows()[0]).toContain('Evaluating…');
  });

  it('refuses an invalid goal in the form with the reason', () => {
    render(<ClinicalGoalsSection />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add goal' }));
    fireEvent.change(screen.getByLabelText('Goal structure'), { target: { value: 'Cord' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save goal' }));
    expect(screen.getByTestId('goal-form-error').textContent).toContain('volume');
    expect(useDoseStore.getState().goals).toEqual([]);
  });

  it('lists a saved protocol after a reload and applying it replaces the current goals @links:SRS-064 @testing:T1', () => {
    act(() => useDoseStore.getState().replaceGoals([cordMax, ptvMax]));
    const first = render(<ClinicalGoalsSection />);
    saveAs('Prostate');
    first.unmount();
    act(() => useDoseStore.getState().replaceGoals([{ ...cordMax, id: 'other', limit: { value: 10, unit: 'Gy' } }]));

    render(<ClinicalGoalsSection />);
    expect(screen.getByRole('option', { name: 'Prostate' })).toBeTruthy();
    choose('Prostate');
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    const goals = useDoseStore.getState().goals;
    const withoutId = (goal: ClinicalGoal) => ({ ...goal, id: '' });
    expect(goals.map(withoutId)).toEqual([cordMax, ptvMax].map(withoutId));
  });

  it('asks before replacing or deleting a protocol, and cancelling leaves it unchanged @links:SRS-064 @testing:T2', () => {
    act(() => useDoseStore.getState().replaceGoals([cordMax]));
    render(<ClinicalGoalsSection />);
    saveAs('H&N');
    act(() => useDoseStore.getState().replaceGoals([ptvMax]));
    saveAs('h&n');
    expect(screen.getByTestId('protocol-confirm').textContent).toContain('Replace protocol "h&n"?');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(JSON.parse(localStorage.getItem('contourlab.dose.protocols')!).protocols[0].goals[0].structureName).toBe('Cord');
    saveAs('h&n');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(JSON.parse(localStorage.getItem('contourlab.dose.protocols')!).protocols[0].goals[0].structureName).toBe('PTV');

    choose('h&n');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByTestId('protocol-confirm').textContent).toContain('Delete protocol "h&n"?');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(JSON.parse(localStorage.getItem('contourlab.dose.protocols')!).protocols).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(JSON.parse(localStorage.getItem('contourlab.dose.protocols')!).protocols).toHaveLength(0);
  });

  it('refuses a damaged protocol and leaves the current goals unchanged @links:SRS-064 @testing:T3', () => {
    localStorage.setItem('contourlab.dose.protocols', JSON.stringify({ version: 1, protocols: [{ name: 'Broken', savedAt: 'x', goals: [{ ...cordMax, kind: 'nonsense' }] }] }));
    act(() => useDoseStore.getState().replaceGoals([ptvMax]));
    render(<ClinicalGoalsSection />);
    expect(screen.getByRole('option', { name: 'Broken (damaged)' })).toBeTruthy();
    choose('Broken');
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(screen.getByTestId('protocol-message').textContent).toContain('cannot be applied');
    expect(useDoseStore.getState().goals).toEqual([ptvMax]);
  });

  it('a protocol applied to another patient finds its structures by name and gives the hand-entered verdicts @links:SYS-026 @testing:T3', () => {
    act(() => {
      useDoseStore.getState().setDvhEntry('cord', linearDvh('cord', 40, 8));
      useDoseStore.getState().setDvhEntry('ptv', linearDvh('ptv', 60, 12));
      useDoseStore.getState().replaceGoals([cordMax, ptvMax]);
    });
    const view = render(<ClinicalGoalsSection />);
    saveAs('Pelvis');
    view.unmount();

    // Another patient: names differ in case and spacing, ids differ.
    const structures: Structure[] = [
      { id: 'p2-cord', name: ' CORD ', type: 'OAR', color: [0, 200, 0], contours: [], isVisible: true },
      { id: 'p2-ptv', name: 'ptv', type: 'PTV', color: [255, 0, 0], contours: [], isVisible: true },
    ];
    act(() => {
      useStructureStore.setState({ structureSets: [{ id: 'p2', label: 'P2', referencedSeriesUID: 'series-a', structures, version: 1 } as StructureSet], activeStructureSetId: 'p2' });
      useDoseStore.getState().setGrid(makeTestGrid({ sopInstanceUID: 'patient-2' }));
      useDoseStore.getState().replaceGoals([]);
      useDoseStore.getState().setDvhEntry('p2-cord', linearDvh('p2-cord', 40, 8));
      useDoseStore.getState().setDvhEntry('p2-ptv', linearDvh('p2-ptv', 60, 12));
    });
    render(<ClinicalGoalsSection />);
    choose('Pelvis');
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    const applied = rows();
    expect(applied[0]).toContain('40.00 Gy');
    expect(applied[0]).toContain('Pass');
    expect(applied[1]).toContain('60.00 Gy');
    expect(applied[1]).toContain('Fail');
  });
});
