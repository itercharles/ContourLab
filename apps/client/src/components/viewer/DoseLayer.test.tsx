import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDoseStore } from '../../core/store/doseStore';
import { combineDoses } from '../../core/dose/doseCombine';
import { createDoseSampler, sampleDose, washColour } from '../../core/dose/doseSampling';
import { makeTestGrid } from '../../core/dose/testDoseGrid';
import DosePanel from '../dose/DosePanel';
import DoseLayer from './DoseLayer';

type Vec3 = [number, number, number];
const views: Record<string, ((p: [number, number]) => Vec3) | 'throw'> = {
  axial: ([x, y]) => [x / 2, y / 2, 2],
  sagittal: ([x, y]) => [2, x / 2, y / 2 / 5],
  coronal: ([x, y]) => [x / 2, 2, y / 2 / 5],
};

vi.mock('../../core/rendering/ViewportManager', () => ({
  ViewportManager: {
    getRenderingEngine: () => ({
      getViewport: (id: string) => {
        const view = views[id];
        if (view === 'throw') throw new Error('broken viewport');
        return view ? { canvasToWorld: view } : undefined;
      },
    }),
  },
}));

const grid = makeTestGrid({ dimensions: [21, 21, 5], dose: ([x, y, z]) => x + y + z });

function viewport(): HTMLDivElement {
  const parent = document.createElement('div');
  const element = document.createElement('div');
  Object.defineProperty(element, 'clientWidth', { value: 60 });
  Object.defineProperty(element, 'clientHeight', { value: 60 });
  parent.appendChild(element);
  document.body.appendChild(parent);
  return element;
}

function move(element: HTMLDivElement, x: number, y: number) {
  act(() => {
    element.parentElement?.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y, bubbles: true }));
  });
}

function renderLayer(id: string, label = id.toUpperCase()) {
  const element = viewport();
  const utils = render(<><DoseLayer viewportId={id} viewportElement={element} label={label} /><DosePanel /></>);
  return { element, ...utils };
}

const isodoseGy = (container: HTMLElement) => Array.from(container.querySelectorAll('[data-testid="isodose-line"]')).map((p) => Number(p.getAttribute('data-dose-gy')));

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  act(() => useDoseStore.getState().setGrid(grid));
});

afterEach(() => {
  vi.restoreAllMocks();
  act(() => useDoseStore.getState().clear());
  views.axial = ([x, y]) => [x / 2, y / 2, 2];
  document.body.innerHTML = '';
});

describe('DoseLayer', () => {
  it('shows the dose on the axial, sagittal and coronal views with one legend and isodose lines @links:SYS-024 @testing:T1', () => {
    for (const id of ['axial', 'sagittal', 'coronal']) {
      const { container, unmount } = renderLayer(id);
      expect(within(container).getByTestId('dose-wash')).toBeTruthy();
      expect(within(container).getAllByTestId('dose-legend-entry')).toHaveLength(4);
      expect(within(screen.getByTestId('dose-layer')).queryByTestId('dose-legend')).toBeNull();
      const drawn = Array.from(container.querySelectorAll('[data-testid="isodose-line"]')).filter((p) => (p.getAttribute('d') ?? '') !== '');
      expect(drawn.length, id).toBeGreaterThan(0);
      unmount();
    }
  });

  it('reads values in Gy without a reference dose and in percent with one, naming the unit @links:SYS-024 @testing:T4', () => {
    const { container, element } = renderLayer('axial');
    expect(within(container).getByTestId('dose-legend').textContent).toContain('Isodose (Gy)');
    expect(within(container).getAllByTestId('dose-legend-entry')[0].textContent).toContain('41.80 Gy (95% max)');
    move(element, 10, 10);
    expect(screen.getByTestId('dose-readout').textContent).toContain('Dose: 12.00 Gy');
    act(() => useDoseStore.getState().setReferenceDoseGy(20));
    expect(within(container).getByTestId('dose-legend').textContent).toContain('Isodose (% of 20.00 Gy)');
    expect(within(container).getAllByTestId('dose-legend-entry')[0].textContent).toContain('95% (19.00 Gy)');
    move(element, 10, 10);
    expect(screen.getByTestId('dose-readout').textContent).toContain('Dose: 60.0% (12.00 Gy)');
  });

  it('moves the isodose lines and relabels the legend and readout when the reference dose changes @links:SRS-060 @testing:T3', () => {
    const { container, element } = renderLayer('axial');
    expect(isodoseGy(container)).toEqual([41.8, 35.2, 22, 13.2]);
    const pathBefore = container.querySelector('[data-level="50"]')?.getAttribute('d');
    act(() => useDoseStore.getState().setReferenceDoseGy(30));
    expect(isodoseGy(container)).toEqual([28.5, 24, 15, 9]);
    expect(container.querySelector('[data-level="50"]')?.getAttribute('d')).not.toBe(pathBefore);
    expect(within(container).getAllByTestId('dose-legend-entry')[2].textContent).toContain('50% (15.00 Gy)');
    move(element, 10, 10);
    expect(screen.getByTestId('dose-readout').textContent).toContain('40.0% (12.00 Gy)');
  });

  it('gives the legend once: in the dose panel, or on the one view told to while the panel is closed @links:SRS-060 @testing:T8', () => {
    const { unmount } = renderLayer('axial');
    expect(within(screen.getByTestId('dose-panel')).getByTestId('dose-legend')).toBeTruthy();
    expect(screen.getAllByTestId('dose-legend')).toHaveLength(1);
    unmount();
    render(<>{['axial', 'sagittal'].map((id) => <DoseLayer key={id} viewportId={id} viewportElement={viewport()} label={id} hasLegend={id === 'axial'} />)}</>);
    expect(screen.getAllByTestId('dose-layer')).toHaveLength(2);
    expect(screen.getAllByTestId('dose-legend')).toHaveLength(1);
  });

  it('draws nothing beyond the grid and says the cursor is outside the dose @links:SRS-060 @testing:T4', () => {
    views.axial = ([x, y]) => [x / 2 + 100, y / 2, 2];
    const { container, element } = renderLayer('axial');
    for (const path of container.querySelectorAll('[data-testid="isodose-line"]')) expect(path.getAttribute('d')).toBe('');
    move(element, 10, 10);
    expect(screen.getByTestId('dose-readout').textContent).toContain('Dose: outside dose');
  });

  it('outlines the grid edge where the view extends beyond it @links:SRS-060 @testing:T7', () => {
    const { container } = renderLayer('axial');
    expect(container.querySelector('[data-testid="dose-grid-edge"]')?.getAttribute('d')).not.toBe('');
  });

  it('shows the dose under the cursor at the pointer position to 0.01 Gy @links:SYS-024 @testing:T5', () => {
    const { element } = renderLayer('axial');
    const sampler = createDoseSampler(grid);
    for (const [x, y] of [[7, 13], [21.4, 3.3], [33, 37]]) {
      move(element, x, y);
      const expected = sampleDose(sampler, [x / 2, y / 2, 2]) as number;
      expect(screen.getByTestId('dose-readout').textContent).toContain(`Dose: ${expected.toFixed(2)} Gy`);
    }
  });

  it('says the dose cannot be shown when drawing fails @links:SRS-060 @testing:T5', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    views.axial = 'throw';
    render(<DoseLayer viewportId="axial" viewportElement={viewport()} label="AXIAL" />);
    expect(screen.getByRole('alert').textContent).toContain('Dose cannot be shown in the axial view.');
    spy.mockRestore();
  });

  it('draws nothing without a dose', () => {
    act(() => useDoseStore.getState().clear());
    const { container } = renderLayer('axial');
    expect(container.querySelector('[data-testid="dose-layer"]')).toBeNull();
  });
});

describe('DoseLayer, a difference', () => {
  const second = makeTestGrid({ dimensions: [21, 21, 5], dose: ([x, y, z]) => 2 * (x + y + z), sopInstanceUID: 'second' });

  it('@links:SRS-069 @testing:T2 draws no isodose lines, a signed legend in Gy, and a signed readout', () => {
    const result = combineDoses(grid, second, 'difference');
    if (!result.ok) throw new Error(result.reason);
    act(() => {
      useDoseStore.getState().setGrid(grid);
      useDoseStore.getState().setSecond(second, 's');
      useDoseStore.getState().showDose('difference', result.grid);
    });
    const { container, element } = renderLayer('axial');
    expect(container.querySelectorAll('[data-testid="isodose-line"]')).toHaveLength(0);
    expect(within(container).queryAllByTestId('dose-legend-entry')).toHaveLength(0);
    expect(within(container).getByTestId('dose-legend').textContent).toContain('Difference (second − first, Gy)');
    expect(within(container).getByTestId('difference-legend-range').textContent).toBe('−44.00 Gy+44.00 Gy');
    move(element, 10, 10);
    expect(screen.getByTestId('dose-readout').textContent).toContain('Difference: +12.00 Gy');
    expect(screen.getByTestId('dose-readout').textContent).not.toContain('%');
  });

  it('@links:SRS-069 @testing:T4 @testing:T5 says there is no difference of 0.01 Gy or more instead of showing a scale, and reads 0.00 Gy without a sign', () => {
    const same = makeTestGrid({ dimensions: [21, 21, 5], dose: ([x, y, z]) => x + y + z + 0.0001, sopInstanceUID: 'same' });
    const result = combineDoses(grid, same, 'difference');
    if (!result.ok) throw new Error(result.reason);
    act(() => {
      useDoseStore.getState().setGrid(grid);
      useDoseStore.getState().setSecond(same, 's');
      useDoseStore.getState().showDose('difference', result.grid);
    });
    const { container, element } = renderLayer('axial');
    expect(within(container).getByTestId('dose-legend').textContent).toContain('No difference of 0.01 Gy or more');
    expect(within(container).queryByTestId('difference-legend-range')).toBeNull();
    move(element, 10, 10);
    expect(screen.getByTestId('dose-readout').textContent).toBe('Difference: 0.00 Gy');
  });
});

describe('washColour', () => {
  it('@links:SRS-069 @testing:T2 hides a small difference below the threshold whatever its sign, and colours the rest by sign', () => {
    const result = combineDoses(
      makeTestGrid({ dimensions: [5, 5, 5], dose: () => 5, sopInstanceUID: 'a' }),
      makeTestGrid({ dimensions: [5, 5, 5], dose: ([x]) => 5 + (x - 2) * 2, sopInstanceUID: 'b' }),
      'difference'
    );
    if (!result.ok) throw new Error(result.reason);
    const difference = result.grid;
    expect(difference.minDoseGy).toBeCloseTo(-4, 5);
    expect(difference.maxDoseGy).toBeCloseTo(4, 5);
    expect(washColour(difference, 0.3, 0.1)).toBeNull();
    expect(washColour(difference, -0.3, 0.1)).toBeNull();
    expect(washColour(difference, Number.NaN, 0.1)).toBeNull();
    const high = washColour(difference, 4, 0.1);
    const low = washColour(difference, -4, 0.1);
    expect(high?.[0]).toBe(255);
    expect(low?.[2]).toBe(255);
    expect(high).not.toEqual(low);
  });

  it('@links:SRS-069 @testing:T4 never colours a difference below 0.01 Gy, whatever the threshold and the sign', () => {
    const differenceOf = (largest: number) => {
      const result = combineDoses(
        makeTestGrid({ dimensions: [5, 5, 5], dose: () => 5, sopInstanceUID: 'a' }),
        makeTestGrid({ dimensions: [5, 5, 5], dose: ([x]) => 5 + ((x - 2) / 2) * largest, sopInstanceUID: 'b' }),
        'difference'
      );
      if (!result.ok) throw new Error(result.reason);
      return result.grid;
    };
    const wide = differenceOf(4);
    for (const sign of [1, -1]) {
      expect(washColour(wide, sign * 0.009, 0)).toBeNull();
      expect(washColour(wide, sign * 0.011, 0)).not.toBeNull();
    }
    const rounding = differenceOf(0.0001);
    expect(washColour(rounding, rounding.maxDoseGy, 0)).toBeNull();
    expect(washColour(rounding, rounding.minDoseGy, 0)).toBeNull();
    const atFloor = { ...wide, minDoseGy: 0, maxDoseGy: 0.01 };
    expect(washColour(atFloor, 0.01, 0)?.every(Number.isFinite)).toBe(true);
  });

  it('keeps the wash of a dose unchanged: below the threshold is hidden, the maximum is drawn', () => {
    const dose = makeTestGrid({ dose: () => 10 });
    expect(washColour(dose, 0.5, 0.1)).toBeNull();
    expect(washColour(dose, 10, 0.1)).not.toBeNull();
  });
});
