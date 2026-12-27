import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RtPlanBeam, RtPlanSummary, Structure } from '@contourlab/shared-types';
import { testBeam, testPoint, withLeaves } from '../../core/dose/testBeam';
import { useDoseStore } from '../../core/store/doseStore';
import { useStructureStore } from '../../core/store/structureStore';
import { useVolumeStore, type LoadedSeries } from '../../core/store/volumeStore';
import PlanStagePanel from '../dose/PlanStagePanel';
import BevViewport from './BevViewport';

const A = [-30, -30, -30, -30, 0, 0, 0, 0];
const B = [0, 0, 0, 0, 20, 20, 20, 20];

function plan(beams: RtPlanBeam[], uid = 'plan'): RtPlanSummary {
  return {
    sopInstanceUID: uid, label: 'P', name: '', intent: '', approvalStatus: 'APPROVED', frameOfReferenceUID: null, referencedStructureSetSopInstanceUID: null,
    targets: [], fractionGroups: [{ number: 1, fractionsPlanned: 1, beams: beams.map((b) => ({ beamNumber: b.number, metersetMU: 100 })) }], beams,
  };
}

const arc = testBeam({ number: 2, name: 'Arc', rotation: 'CW', gantryStart: 181, gantryStop: 179, collimator: 30, controlPoints: [181, 270, 0, 90, 179].map((gantry, i) => testPoint({ gantry, collimator: 30, metersetWeight: i / 4 })) });
const steps = withLeaves(testBeam({ name: 'Steps' }), [A, A, B, B], [0, 0.4, 0.4, 1]);

const square = (id: string, isVisible: boolean) => ({
  id, name: id, type: 'PTV', color: [255, 0, 0], isLocked: false, volume_cc: 0, isVisible,
  contours: [{ referencedSOPInstanceUID: '', slicePosition: 0, isClosed: true, points: new Float32Array([-10, -10, 0, 10, -10, 0, 10, 10, 0, -10, 10, 0]) }],
}) as unknown as Structure;

const show = (beams: RtPlanBeam[], uid?: string) => act(() => useDoseStore.getState().setPlan({ status: 'loaded', plan: plan(beams, uid) }));
const text = () => screen.getByTestId('bev-text').textContent;

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const volume = { seriesUID: 's', dimensions: [2, 2, 2], spacing: [2, 2, 2], origin: [0, 0, 0], directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1], pixelData: new Int16Array(0), windowCenter: 0, windowWidth: 1 };
  act(() => {
    useDoseStore.getState().clear();
    useDoseStore.setState({ beamView: null });
    useVolumeStore.setState({ loadedSeries: [{ seriesUID: 's', volume, series: { patientPosition: 'HFS', instances: [] } } as unknown as LoadedSeries], activeSeriesUID: 's' });
    useStructureStore.setState({ structureSets: [{ id: 'set', label: '', version: 1, referencedSeriesUID: 's', structures: [square('Shown', true), square('Hidden', false)] }], activeStructureSetId: 'set', activeStructureId: null } as never);
  });
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('BevViewport @links:SRS-076', () => {
  it('@testing:T7 says what to load without a plan', () => {
    render(<BevViewport />);
    expect(screen.getByTestId('bev-no-plan').textContent).toContain('Load a dose with its plan');
  });

  it('@testing:T7 shows the beam, its angles, jaws, leaves, open area, patient letters and only the structures shown', () => {
    render(<BevViewport />);
    show([steps]);
    expect(text()).toBe('StepsG 0.0° C 0.0° T 0.0°Segment 1 / 2');
    for (const id of ['bev-jaws', 'bev-leaves', 'bev-aperture']) expect(screen.getByTestId(id).getAttribute('d'), id).toBeTruthy();
    for (const jaw of ['X1', 'X2', 'Y1', 'Y2']) expect(screen.getByText(jaw)).toBeTruthy();
    expect([...document.querySelectorAll('[data-edge]')].map((e) => e.textContent)).toEqual(['R', 'L', 'S', 'I']);
    expect(screen.getAllByTestId('bev-structure').map((e) => e.getAttribute('data-structure'))).toEqual(['Shown']);
    expect(screen.queryByTestId('bev-notes')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('@testing:T7 turns the field with the collimator and not the patient', () => {
    render(<BevViewport />);
    show([arc]);
    expect(screen.getByTestId('bev-field').getAttribute('transform')).toContain('rotate(30)');
    expect(text()).toContain('C 30.0°');
  });

  it('@testing:T4 keeps the field and leaves the anatomy out, with the reason, when the patient cannot be placed', () => {
    render(<BevViewport />);
    show([{ ...steps, patientPosition: 'FFS', accessories: ['wedge', 'block'] }]);
    expect(screen.getByTestId('bev-aperture')).toBeTruthy();
    expect(screen.queryByTestId('bev-structure')).toBeNull();
    expect(document.querySelector('[data-edge]')).toBeNull();
    expect(screen.getByTestId('bev-notes').textContent).toMatch(/Anatomy not shown: .*differs.* Not drawn: wedge, block\./);
  });
});

describe('the beam and step chosen @links:SRS-077', () => {
  const rows = () => screen.getByTestId('beam-steps').querySelectorAll('button');
  const chosen = () => [...rows()].findIndex((row) => row.getAttribute('aria-pressed') === 'true');

  it('@testing:T4 steps with the wheel and the arrow keys and stops at both ends', () => {
    render(<BevViewport />);
    show([arc]);
    const view = screen.getByTestId('bev');
    fireEvent.wheel(view, { deltaY: 100 });
    expect(text()).toContain('G 270.0°');
    fireEvent.wheel(view, { deltaY: 15 });
    expect(text()).toContain('Control point 2 / 5');
    fireEvent.keyDown(view, { key: 'ArrowDown' });
    expect(text()).toContain('Control point 3 / 5');
    for (let i = 0; i < 9; i += 1) fireEvent.keyDown(view, { key: 'ArrowDown' });
    expect(text()).toContain('Control point 5 / 5');
    for (let i = 0; i < 9; i += 1) fireEvent.wheel(view, { deltaY: -100 });
    expect(text()).toContain('Control point 1 / 5');
  });

  it('@testing:T5 shares the beam and step with the tables of the Plan stage, and starts anew with another plan', () => {
    render(<><BevViewport /><PlanStagePanel /></>);
    show([testBeam({ name: 'Setup', deliveryType: 'SETUP', number: 9 }), steps, arc]);
    // The first beam that treats.
    expect(text()).toContain('Steps');
    expect([...rows()].map((row) => [...row.children].map((c) => c.textContent))).toEqual([['1', '0.0°', '40.0', '40.0'], ['2', '0.0°', '60.0', '100.0']]);
    fireEvent.click(rows()[1]);
    expect(text()).toContain('Segment 2 / 2');
    fireEvent.click(screen.getByRole('button', { name: /^Arc/ }));
    expect(text()).toContain('ArcG 181.0°');
    expect(rows()).toHaveLength(5);
    fireEvent.wheel(screen.getByTestId('bev'), { deltaY: 100 });
    expect(chosen()).toBe(1);
    show([arc, steps], 'another');
    expect(text()).toContain('Control point 1 / 5');
    expect(chosen()).toBe(0);
  });
});
