import type { ClinicalGoal } from '@contourlab/shared-types';
import { act, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDoseStore } from '../../core/store/doseStore';
import { useVolumeStore, type LoadedSeries } from '../../core/store/volumeStore';
import { useUIStore } from '../../core/store/uiStore';
import { combineDoses } from '../../core/dose/doseCombine';
import { makeTestGrid } from '../../core/dose/testDoseGrid';
import { linearDvh, seedStructures, setVisible } from '../dose/doseTestState';
import PlanStagePanel from '../dose/PlanStagePanel';
import DvhPlotTable from './DvhPlotTable';
import FourthViewport from './FourthViewport';

const mocks = vi.hoisted(() => ({ query: vi.fn(), load: vi.fn() }));
vi.mock('../../core/dicom/dicomWebClient', async (original) => ({ ...(await original<object>()), queryRtdoseInstancesForStudy: mocks.query }));
vi.mock('../../core/dose/doseReview', () => ({ loadRtdose: mocks.load }));
vi.mock('./ThreeDViewport', () => ({ default: () => <div data-testid="three-d" /> }));

function loadWithCurves() {
  act(() => {
    useDoseStore.getState().setGrid(makeTestGrid({ dose: () => 60 }));
    useDoseStore.getState().setDvhEntry('ptv', linearDvh('ptv', 60, 20));
    useDoseStore.getState().setDvhEntry('cord', linearDvh('cord', 40, 5, false));
    useDoseStore.getState().setFourthViewMode('dvh');
  });
}

function pointAt(kind: 'pointerMove' | 'click', clientX: number, clientY: number) {
  const svg = screen.getByRole('img', { name: 'Dose-volume histogram' });
  // jsdom's PointerEvent drops clientX/clientY, so set them on the event.
  const event = createEvent[kind](svg);
  Object.defineProperty(event, 'clientX', { value: clientX });
  Object.defineProperty(event, 'clientY', { value: clientY });
  fireEvent(svg, event);
}

const row = (name: string) => screen.getByTestId('dvh-view-table').querySelector(`[data-structure="${name}"]`) as HTMLElement;

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  seedStructures();
  act(() => {
    useDoseStore.getState().clear();
    useDoseStore.setState({ volumeUnit: 'percent', dvhDoseUnit: 'percent', vdQueryGy: null, goals: [] });
    useUIStore.getState().resetMaximizeViewport();
  });
});

afterEach(() => act(() => useDoseStore.getState().clear()));

/** Opens the right-click menu of the DVH view and presses a button in it. */
function choose(name: string | RegExp) {
  fireEvent.contextMenu(screen.getByTestId('dvh-plot'));
  fireEvent.click(screen.getByRole('button', { name }));
}

describe('DVH plot', () => {
  it('always offers 3D and DVH, and keeps the choice when the dose goes @links:SRS-062 @testing:T1', () => {
    render(<FourthViewport />);
    expect(screen.getByTestId('three-d')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'DVH' }));
    expect(screen.getByTestId('dvh-no-dose')).toBeTruthy();
    act(() => useDoseStore.getState().setGrid(makeTestGrid()));
    expect(screen.queryByTestId('dvh-no-dose')).toBeNull();
    expect(screen.getByTestId('dvh-plot')).toBeTruthy();
    act(() => useDoseStore.getState().clear());
    expect(screen.queryByTestId('dvh-plot')).toBeNull();
    expect(screen.getByTestId('dvh-no-dose')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    expect(screen.queryByTestId('dvh-no-dose')).toBeNull();
  });

  it('without a dose says what is missing and loads a dose of the study @links:SRS-062 @testing:T9', async () => {
    const text = () => screen.getByTestId('dvh-no-dose').textContent;
    act(() => {
      useVolumeStore.setState({ loadedSeries: [], activeSeriesUID: null });
      useDoseStore.getState().setFourthViewMode('dvh');
    });
    render(<FourthViewport />);
    expect(text()).toContain('Load an image set and a dose');
    const open = (study: string) => act(async () => useVolumeStore.setState({ loadedSeries: [{ seriesUID: study, study: { studyInstanceUID: study } } as unknown as LoadedSeries], activeSeriesUID: study }));
    mocks.query.mockResolvedValueOnce([]);
    await open('no-dose');
    expect(text()).toContain('no RT Dose');
    mocks.query.mockRejectedValueOnce(new Error('Repository is away'));
    await open('failing');
    expect(text()).toContain('Repository is away');
    const instance = { sopInstanceUID: 'd1', description: 'Plan A', doseType: 'PHYSICAL', summationType: 'PLAN' };
    mocks.query.mockResolvedValueOnce([instance]);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry' })));
    fireEvent.click(screen.getByRole('button', { name: 'Load dose Plan A' }));
    expect(mocks.load).toHaveBeenCalledWith(instance);
    act(() => useDoseStore.getState().setLoadError('The dose is in relative units.'));
    expect(screen.getByRole('alert').textContent).toContain('relative units');
  });

  it.each(['3d', 'dvh', 'bev'] as const)('opens the view menu at the cursor on a right-click, showing %s @links:SRS-018 @testing:T6', (mode) => {
    loadWithCurves();
    act(() => useDoseStore.getState().setFourthViewMode(mode));
    render(<FourthViewport />);
    const isBrowserMenuOpen = fireEvent.contextMenu(screen.getByTestId({ '3d': 'three-d', dvh: 'dvh-plot', bev: 'bev-no-plan' }[mode]), { clientX: 40, clientY: 30 });
    expect(isBrowserMenuOpen).toBe(false);
    const menu = screen.getByRole('button', { name: 'Maximize View' }).parentElement;
    expect(menu?.style.left).toBe('40px');
    expect(menu?.style.top).toBe('30px');
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('button', { name: 'Maximize View' })).toBeNull();
  });

  it('draws a curve per structure shown in its colour, axes in the chosen units @links:SRS-062 @testing:T2', () => {
    loadWithCurves();
    render(<FourthViewport />);
    const curves = screen.getAllByTestId('dvh-curve');
    expect(curves.map((c) => [c.getAttribute('data-structure'), c.getAttribute('stroke')])).toEqual([['PTV', 'rgb(255, 0, 0)'], ['Cord', 'rgb(0, 200, 0)']]);
    expect(screen.getByTestId('dvh-dose-axis').textContent).toBe('Dose (Gy)');
    expect(screen.getByTestId('dvh-volume-axis').textContent).toContain('Volume (%)');
    act(() => useDoseStore.getState().setReferenceDoseGy(50));
    expect(screen.getByTestId('dvh-dose-axis').textContent).toBe('Dose (% of 50.00 Gy)');
    choose('cm³');
    expect(screen.getByTestId('dvh-volume-axis').textContent).toContain('Volume (cm³)');
  });

  it('shows the structure, dose and volume of the nearest point under the pointer @links:SRS-062 @testing:T3', () => {
    loadWithCurves();
    render(<FourthViewport />);
    // Plot box: x 44..388 for 0..60 Gy, y 12..268 for 100..0%. PTV at 30 Gy has 50% → (216, 140).
    pointAt('pointerMove', 216, 140);
    expect(screen.getByTestId('dvh-hover').textContent).toBe('PTV: 30.00 Gy, 50.0%');
  });

  it('dashes an incomplete structure and says that it is incomplete @links:SRS-062 @testing:T4', () => {
    loadWithCurves();
    render(<FourthViewport />);
    const [ptv, cord] = screen.getAllByTestId('dvh-curve');
    expect(ptv.getAttribute('stroke-dasharray')).toBeNull();
    expect(cord.getAttribute('stroke-dasharray')).toBe('5 3');
    expect(screen.getByTestId('dvh-notes').textContent).toMatch(/^Cord: incomplete, [\d.]+% outside the dose$/);
  });

  it('reads in the statistics table the volume of every plotted structure at the dose under the pointer, and at a dose kept by a click @links:SRS-062 @testing:T5', () => {
    loadWithCurves();
    render(<><FourthViewport /><DvhPlotTable /></>);
    const reads = () => screen.getAllByTestId('dvh-read').map((cell) => cell.textContent);
    expect(reads()).toEqual(['–', '–']);
    // 30 Gy. The samples behind linearDvh are its maximum, half of it and 0, a third of the volume each.
    pointAt('pointerMove', 216, 20);
    expect(screen.getByTestId('dvh-view-table').textContent).toContain('V 30.00 Gy');
    expect(reads()).toEqual(['66.7%', '33.3%']);
    pointAt('click', 216, 20);
    fireEvent.pointerLeave(screen.getByRole('img', { name: 'Dose-volume histogram' }));
    expect(screen.queryByTestId('dvh-cursor')).toBeNull();
    expect(screen.getByTestId('dvh-fixed-dose')).toBeTruthy();
    expect(useDoseStore.getState().vdQueryGy).toBe(30);
    expect(reads()).toEqual(['66.7%', '33.3%']);
    choose(/Clear 30.00 Gy line/);
    expect(reads()).toEqual(['–', '–']);
    // Outside the axes nothing is read.
    pointAt('pointerMove', 10, 140);
    expect(reads()).toEqual(['–', '–']);
  });

  it('plots the structures shown in the structure list without listing them; the statistics table highlights a curve and follows the unit @links:SRS-062 @testing:T6', () => {
    act(() => {
      useDoseStore.getState().setGrid(makeTestGrid({ dose: () => 60 }));
      useDoseStore.getState().setDvhEntry('ptv', linearDvh('ptv', 60, 20));
      useDoseStore.getState().setFourthViewMode('dvh');
      setVisible('ptv', false);
      setVisible('cord', false);
    });
    render(<><FourthViewport /><DvhPlotTable /></>);
    expect(screen.queryAllByTestId('dvh-curve')).toHaveLength(0);
    expect(screen.getByTestId('dvh-plot').textContent).toContain('Show a structure in the structure list');
    expect(screen.queryByTestId('dvh-notes')).toBeNull();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    act(() => { setVisible('ptv', true); setVisible('cord', true); });
    expect(screen.getAllByTestId('dvh-curve')).toHaveLength(1);
    expect(screen.getByTestId('dvh-plot').querySelector('table')).toBeNull();
    expect(screen.getByTestId('dvh-notes').textContent).toBe('Cord: recomputing…');

    expect(row('Cord').textContent).toContain('Recomputing');
    fireEvent.mouseEnter(row('PTV'));
    expect(screen.getByTestId('dvh-curve').getAttribute('data-highlighted')).toBe('true');
    const stats = () => Object.fromEntries([...row('PTV').querySelectorAll('[data-stat]')].map((c) => [c.getAttribute('data-stat'), c.textContent]));
    expect(stats()).toEqual({ Min: '0.00', Max: '60.00', Mean: '30.00', D98: '1.20', D95: '3.00', D50: '30.00', D2: '58.80' });
    act(() => useDoseStore.getState().setReferenceDoseGy(50));
    expect(stats()).toMatchObject({ Max: '120.0', Mean: '60.0' });
    expect(screen.getByTestId('dvh-view-table').textContent).toContain('Mean (%)');
  });

  it('has no control over the plot but the tabs of the view; the menu holds the units @links:SRS-062 @testing:T11', () => {
    loadWithCurves();
    render(<FourthViewport />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['3D', 'DVH', 'BEV']);
    fireEvent.contextMenu(screen.getByTestId('dvh-plot'));
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['3D', 'DVH', 'BEV', 'Maximize View', 'Gy', '% ref', '%', 'cm³']);
  });

  it('shows doses in Gy or percent as chosen, percent only with a reference dose @links:SRS-062 @testing:T7', () => {
    loadWithCurves();
    render(<FourthViewport />);
    fireEvent.contextMenu(screen.getByTestId('dvh-plot'));
    expect((screen.getByRole('button', { name: '% ref' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.mouseDown(document.body);
    act(() => useDoseStore.getState().setReferenceDoseGy(50));
    expect(screen.getByTestId('dvh-dose-axis').textContent).toBe('Dose (% of 50.00 Gy)');
    choose('Gy');
    expect(screen.getByTestId('dvh-dose-axis').textContent).toBe('Dose (Gy)');
    choose('% ref');
    act(() => useDoseStore.getState().setReferenceDoseGy(null));
    expect(screen.getByTestId('dvh-dose-axis').textContent).toBe('Dose (Gy)');
  });

  it('marks the goals of the plotted structures with their verdict @links:SRS-062 @testing:T8', () => {
    loadWithCurves();
    const goal = (id: string, structureName: string, more: Partial<ClinicalGoal>): ClinicalGoal =>
      ({ id, structureName, kind: 'max', comparison: 'at-most', limit: { value: 50, unit: 'Gy' }, ...more });
    act(() => useDoseStore.getState().replaceGoals([
      goal('a', 'PTV', { kind: 'dose-at-volume', volume: { value: 30, unit: 'percent' }, comparison: 'at-least', limit: { value: 45, unit: 'Gy' } }),
      goal('b', 'PTV', {}),
      goal('c', 'Cord', {}),
      goal('d', 'PTV', { kind: 'mean' }),
      goal('e', 'Lung', {}),
    ]));
    render(<FourthViewport />);
    // The cord is partly outside the dose grid, so its goal has no verdict; a mean has no point on the plot.
    expect(screen.getAllByTestId('dvh-goal').map((g) => [g.querySelector('title')?.textContent, g.getAttribute('data-status')])).toEqual([
      ['PTV D30% ≥ 45 Gy: pass', 'pass'],
      ['PTV Dmax ≤ 50 Gy: fail', 'fail'],
      ['Cord Dmax ≤ 50 Gy: not evaluated', 'not-evaluated'],
    ]);
    act(() => setVisible('ptv', false));
    expect(screen.getAllByTestId('dvh-goal')).toHaveLength(1);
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

describe('the DVHs of two doses in the view @links:SRS-079', () => {
  /** 60 Gy to the PTV in the first dose and 50 Gy in the second, in which the PTV is incomplete. */
  function loadTwo(second = {}) {
    loadWithCurves();
    act(() => {
      const store = useDoseStore.getState();
      store.setGrid(makeTestGrid({ dose: () => 60, sopInstanceUID: 'a', description: 'Plan A' }));
      store.setSecond(makeTestGrid({ dose: () => 70, sopInstanceUID: 'b', description: 'Plan B', ...second }), 's');
      setVisible('cord', false);
      store.setDvhEntry('ptv', linearDvh('ptv', 60, 20));
      store.setDvhEntry('ptv', linearDvh('ptv', 50, 15, false), 'comparedDvh');
    });
  }
  const curves = () => screen.queryAllByTestId('dvh-curve').map((e) => [e.getAttribute('data-dose'), e.getAttribute('stroke'), e.getAttribute('stroke-dasharray')]);
  const cells = (stat: string) => screen.getAllByTestId('dvh-view-row').map((e) => [e.getAttribute('data-dose'), e.querySelector(`[data-stat="${stat}"]`)?.textContent]);

  it('@testing:T1 draws the first dose solid and the second dotted in the colour of the structure, and names them', () => {
    loadTwo();
    act(() => useDoseStore.getState().setDvhEntry('ptv', linearDvh('ptv', 50, 20), 'comparedDvh'));
    render(<FourthViewport />);
    const both = [['First', 'rgb(255, 0, 0)', null], ['Second', 'rgb(255, 0, 0)', '1.5 3']];
    expect(curves()).toEqual(both);
    expect(screen.getByTestId('dvh-doses').textContent).toBe('First: Plan ASecond: Plan B');
    pointAt('pointerMove', 44 + (344 * 25) / 70, 12 + 256 * 0.5);
    expect(screen.getByTestId('dvh-hover').textContent).toContain('PTV (second): ');
    act(() => {
      const store = useDoseStore.getState();
      store.showDose('second', store.second!);
      store.setDvhEntry('ptv', linearDvh('ptv', 50, 20));
      store.setDvhEntry('ptv', linearDvh('ptv', 60, 20), 'comparedDvh');
    });
    expect(curves()).toEqual(both);
  });

  it('@testing:T2 @testing:T6 lists a row for each dose with its own values and its own incomplete mark', () => {
    loadTwo();
    render(<><FourthViewport /><DvhPlotTable /></>);
    expect(cells('Max')).toEqual([['First', '60.00'], ['Second', '50.00']]);
    act(() => useDoseStore.getState().setVdQueryGy(30));
    expect(screen.getAllByTestId('dvh-read').map((e) => e.textContent)).toHaveLength(2);
    const [first, second] = screen.getAllByTestId('dvh-view-row');
    expect(first.textContent).not.toContain('incomplete');
    expect(second.textContent).toContain('incomplete, 25.0% outside the dose');
    expect(screen.getByTestId('dvh-notes').textContent).toBe('PTV (second): incomplete, 25.0% outside the dose');
    expect(curves()[1][2]).toBe('5 3 1.5 3');
  });

  it('@testing:T4 takes both curves off with the structure, and says when a result of the second dose is recomputed', () => {
    loadTwo();
    render(<FourthViewport />);
    act(() => useDoseStore.getState().setDvhEntry('ptv', { status: 'recomputing' }, 'comparedDvh'));
    expect(curves().map(([dose]) => dose)).toEqual(['First']);
    expect(screen.getByTestId('dvh-notes').textContent).toBe('PTV (second): recomputing…');
    act(() => useDoseStore.getState().setDvhEntry('ptv', { status: 'recomputing' }));
    expect(screen.getByTestId('dvh-notes').textContent).toBe('PTV (both): recomputing…');
    act(() => setVisible('ptv', false));
    expect(curves()).toEqual([]);
  });

  it('@testing:T5 shows the dose shown alone for doses that are not alike, with the reason, and after the second dose is removed', () => {
    loadTwo({ doseType: 'EFFECTIVE' });
    act(() => useDoseStore.setState({ comparedDvh: {} }));
    render(<><FourthViewport /><DvhPlotTable /></>);
    expect(curves()).toEqual([[null, 'rgb(255, 0, 0)', null]]);
    expect(screen.queryByTestId('dvh-doses')).toBeNull();
    expect(screen.getByTestId('dvh-notes').textContent).toContain('Second dose not plotted: The doses are of different types (PHYSICAL and EFFECTIVE), so they cannot be compared.');
    act(() => useDoseStore.getState().removeSecond());
    expect(screen.queryByTestId('dvh-notes')).toBeNull();
    expect(cells('Max')).toEqual([[null, '60.00']]);
  });

  const goal = (id: string, structureName: string, value: number) => ({ id, structureName, kind: 'max', comparison: 'at-most', limit: { value, unit: 'Gy' } }) as ClinicalGoal;
  /** Shows the second dose, with the results the two lanes would then hold. */
  function showSecond() {
    act(() => {
      const store = useDoseStore.getState();
      store.showDose('second', store.second!);
      store.setDvhEntry('ptv', linearDvh('ptv', 50, 15));
      store.setDvhEntry('ptv', linearDvh('ptv', 60, 20), 'comparedDvh');
    });
  }
  const goalRows = () => screen.getAllByTestId('goal-row').map((e) => [e.getAttribute('data-dose'), e.querySelector('[data-testid="goal-achieved"]')?.textContent, e.querySelector('[data-testid="goal-verdict"]')?.textContent]);

  it('@testing:T7 marks a goal with the verdict of the dose shown, named, and reads both doses against the one reference', () => {
    loadTwo();
    act(() => {
      useDoseStore.getState().addGoal(goal('g', 'PTV', 55));
      useDoseStore.getState().setReferenceDoseGy(50);
    });
    render(<><FourthViewport /><PlanStagePanel /></>);
    const mark = () => screen.getAllByTestId('dvh-goal').map((e) => e.querySelector('title')?.textContent);
    expect(mark()).toEqual(['PTV Dmax ≤ 55 Gy (first dose): fail']);
    expect(cells('Max')).toEqual([['First', '120.0'], ['Second', '100.0']]);
    expect(screen.getByTestId('statistics-base').textContent).toBe('Doses in % of 50.00 Gy');
    expect(screen.getByTestId('dvh-dose-axis').textContent).toBe('Dose (% of 50.00 Gy)');
    showSecond();
    expect(mark()).toEqual(['PTV Dmax ≤ 55 Gy (second dose): pass']);
  });

  it('@testing:T8 gives each goal a row for each dose with its own value and verdict, whichever is shown, and one row without a comparison', () => {
    loadTwo();
    act(() => {
      useDoseStore.getState().setDvhEntry('ptv', linearDvh('ptv', 50, 20), 'comparedDvh');
      useDoseStore.getState().addGoal(goal('g', 'PTV', 55));
    });
    render(<PlanStagePanel />);
    const both = [['First', '60.00 Gy', 'Fail'], ['Second', '50.00 Gy', 'Pass']];
    expect(goalRows()).toEqual(both);
    expect(screen.getAllByRole('button', { name: /^Remove goal/ })).toHaveLength(1);
    showSecond();
    expect(goalRows()).toEqual(both);
    act(() => useDoseStore.getState().removeSecond());
    act(() => useDoseStore.getState().setDvhEntry('ptv', linearDvh('ptv', 60, 20)));
    expect(goalRows()).toEqual([[null, '60.00 Gy', 'Fail']]);
  });

  it('@testing:T9 a goal not evaluated for one dose says why and keeps the verdict of the other', () => {
    loadTwo();
    act(() => useDoseStore.getState().addGoal(goal('g', 'PTV', 55)));
    render(<PlanStagePanel />);
    const [first, second] = screen.getAllByTestId('goal-row');
    expect(first.textContent).toContain('Fail');
    expect(second.textContent).toContain('Not evaluated: Incomplete: 25.0%');
    expect(second.textContent).not.toMatch(/Pass|Fail/);
  });
});
