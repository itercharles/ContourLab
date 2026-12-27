import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { RtPlanBeam, StructureSet } from '@contourlab/shared-types';
import ThreeDViewport from './ThreeDViewport';
import { makeTestGrid } from '../../core/dose/testDoseGrid';
import { testBeam, testPoint } from '../../core/dose/testBeam';
import { useDoseStore } from '../../core/store/doseStore';
import { useStructureStore } from '../../core/store/structureStore';
import { useVolumeStore, type LoadedSeries } from '../../core/store/volumeStore';

const mocks = vi.hoisted(() => ({
  // renderSnapshot is async on the production interface; the tests await on
  // mock results so the mock returns a resolved Promise.
  renderSnapshot: vi.fn(async (snapshot) => ({
    structureCount: snapshot.structures.length,
    ctReady: true,
  })),
  resize: vi.fn(),
  resetCamera: vi.fn(),
  setViewDirection: vi.fn(),
  rotateCamera: vi.fn(),
  setCTSurface: vi.fn(),
  setIsodose: vi.fn((layer: unknown) => layer !== null),
  projectSegment: vi.fn((from: number[], to: number[]) => [[100 + from[0], 100 + from[1]], [100 + to[0], 100 + to[1]]]),
  destroy: vi.fn(),
  getCamera: vi.fn(() => ({ viewUp: [0, 1, 0], viewPlaneNormal: [0, 0, 1] })),
  onCameraChange: vi.fn(() => vi.fn()),
}));

vi.mock('../../core/rendering/threeDScene', () => {
  class GpuUnavailableError extends Error {
    constructor(public readonly reason: string, public readonly rendererName?: string) {
      super(reason);
      this.name = 'GpuUnavailableError';
    }
  }
  class ThreeDInitError extends Error {
    constructor(public readonly step: string, cause: unknown) {
      super(`init step "${step}" failed: ${cause instanceof Error ? cause.message : String(cause)}`);
      this.name = 'ThreeDInitError';
    }
  }
  class GpuContextLostError extends Error {
    constructor() {
      super('WebGL context lost');
      this.name = 'GpuContextLostError';
    }
  }
  return {
    GpuUnavailableError,
    ThreeDInitError,
    GpuContextLostError,
    createThreeDScene: vi.fn(() => ({
      renderSnapshot: mocks.renderSnapshot,
      resize: mocks.resize,
      resetCamera: mocks.resetCamera,
      setViewDirection: mocks.setViewDirection,
      rotateCamera: mocks.rotateCamera,
      setCTSurface: mocks.setCTSurface,
      setIsodose: mocks.setIsodose,
      projectSegment: mocks.projectSegment,
      destroy: mocks.destroy,
      getCamera: mocks.getCamera,
      onCameraChange: mocks.onCameraChange,
    })),
  };
});

class ResizeObserverMock {
  observe() {}
  disconnect() {}
}

function makeLoadedSeries(pixelData: Float32Array = new Float32Array(4 * 4 * 2).fill(250)): LoadedSeries {
  return {
    seriesUID: 'series-1',
    cornerstoneVolumeId: 'volume-1',
    volume: {
      seriesUID: 'series-1',
      dimensions: [4, 4, 2],
      spacing: [1, 1, 2],
      origin: [0, 0, 0],
      directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      pixelData,
      windowCenter: 40,
      windowWidth: 400,
    },
    patient: {
      id: 'patient-1',
      mrn: '123',
      name: { given: 'Ada', family: 'Lovelace' },
      dateOfBirth: '1815-12-10',
      studies: [],
    },
    study: {
      studyInstanceUID: 'study-1',
      studyDate: '2026-05-08',
      studyDescription: 'Planning CT',
      series: [],
    },
    series: {
      seriesInstanceUID: 'series-1',
      seriesDescription: 'Thorax CT',
      modality: 'CT',
      instances: [],
    },
  };
}

function makeStructureSet(): StructureSet {
  return {
    id: 'ss-1',
    label: 'Structures',
    referencedSeriesUID: 'series-1',
    version: 1,
    structures: [
      {
        id: 'structure-1',
        name: 'PTV',
        type: 'PTV',
        color: [0, 0, 255],
        isVisible: true,
        isLocked: false,
        volume_cc: 1.2,
        contours: [
          {
            referencedSOPInstanceUID: 'sop-1',
            slicePosition: 0,
            isClosed: true,
            points: new Float32Array([
              0, 0, 0,
              1, 0, 0,
              1, 1, 0,
              0, 1, 0,
            ]),
          },
        ],
      },
    ],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('ResizeObserver', ResizeObserverMock);
  document.body.innerHTML = '';
  act(() => useDoseStore.getState().clear());
  useVolumeStore.setState({
    loadedSeries: [makeLoadedSeries()],
    activeSeriesUID: 'series-1',
    isLoading: false,
    loadError: null,
  });
  useStructureStore.setState({
    structureSets: [makeStructureSet()],
    activeStructureSetId: 'ss-1',
    activeStructureId: 'structure-1',
    dirtySeriesUIDs: [],
    repositoryDirtySeriesUIDs: [],
  });
});

function openMenu() {
  fireEvent.contextMenu(screen.getByLabelText('3D viewport'), { clientX: 40, clientY: 30 });
}

const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

function choose(name: string) {
  openMenu();
  fireEvent.click(button(name));
}

describe('ThreeDViewport', () => {
  it('renders the live 3D viewport status instead of the old placeholder @links:SRS-028 @testing:T4 @links:SYS-014 @testing:T1', async () => {
    render(<ThreeDViewport />);

    expect(screen.getByLabelText('3D viewport')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText(/1 visible structure/i)).toBeTruthy();
    });
  });

  it('re-renders the scene once the voxels have loaded @links:SRS-028 @testing:T5', async () => {
    const series = makeLoadedSeries(new Float32Array(0));
    useVolumeStore.setState({ loadedSeries: [series] });
    render(<ThreeDViewport />);
    await waitFor(() => expect(mocks.renderSnapshot).toHaveBeenCalled());
    const callsBefore = mocks.renderSnapshot.mock.calls.length;

    series.volume.pixelData = new Float32Array(4 * 4 * 2).fill(250);

    await waitFor(() => expect(mocks.renderSnapshot.mock.calls.length).toBeGreaterThan(callsBefore));
  });

  it('does not re-render for voxels when they are already loaded @links:SRS-028 @testing:T5', async () => {
    render(<ThreeDViewport />);
    await waitFor(() => expect(mocks.renderSnapshot).toHaveBeenCalled());
    const callsBefore = mocks.renderSnapshot.mock.calls.length;

    await new Promise((resolve) => setTimeout(resolve, 600));

    expect(mocks.renderSnapshot.mock.calls.length).toBe(callsBefore);
  });

  it('shows the orientation markers over the viewport while a series is active', async () => {
    render(<ThreeDViewport />);

    await waitFor(() => {
      expect(screen.getByRole('group', { name: 'Patient orientation (3D)' })).toBeTruthy();
    });
  });

  it('lets the user reset the 3D camera @links:SYS-014 @testing:T2', async () => {
    render(<ThreeDViewport />);

    choose('Reset view');
    expect(mocks.resetCamera).toHaveBeenCalledTimes(1);
  });

  it('offers in its menu a button for each patient direction that sets the view from it @links:SYS-022 @testing:T1 @links:SRS-046 @testing:T2', () => {
    render(<ThreeDViewport />);

    expect(screen.queryAllByRole('button')).toHaveLength(0);
    openMenu();
    const group = screen.getByRole('group', { name: 'View from' });
    expect(group.querySelectorAll('button')).toHaveLength(6);
    const names: Array<[string, string]> = [
      ['View from anterior', 'A'],
      ['View from posterior', 'P'],
      ['View from left', 'L'],
      ['View from right', 'R'],
      ['View from superior', 'S'],
      ['View from inferior', 'I'],
    ];
    for (const [name, letter] of names) {
      openMenu();
      expect(button(name).textContent).toBe(letter);
      fireEvent.click(button(name));
      expect(screen.queryByRole('group', { name: 'View from' })).toBeNull();
      expect(mocks.setViewDirection).toHaveBeenLastCalledWith(letter);
    }
    expect(mocks.setViewDirection).toHaveBeenCalledTimes(6);
  });

  it('disables the direction buttons with no series active @links:SRS-046 @testing:T2', () => {
    useVolumeStore.setState({ loadedSeries: [], activeSeriesUID: null });
    render(<ThreeDViewport />);

    openMenu();
    for (const name of ['View from anterior', 'View from inferior']) {
      expect(button(name).disabled).toBe(true);
    }
  });

  it('disables the direction buttons after a render error @links:SRS-046 @testing:T2', async () => {
    mocks.renderSnapshot.mockImplementationOnce(async () => {
      throw new Error('vtk blew up');
    });
    render(<ThreeDViewport />);

    openMenu();
    await waitFor(() => {
      expect(button('View from left').disabled).toBe(true);
    });
  });

  it('turns with the arrow keys and leaves other keys alone @links:SYS-014 @testing:T3', () => {
    render(<ThreeDViewport />);
    const view = screen.getByLabelText('3D viewport');
    expect(view.tabIndex).toBe(0);
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'a']) fireEvent.keyDown(view, { key });
    fireEvent.keyDown(view, { key: 'ArrowLeft', metaKey: true });
    expect(mocks.rotateCamera.mock.calls).toEqual([[-15, 0], [15, 0], [0, 10], [0, -10]]);
  });

  it('looks from the direction whose letter is clicked @links:SRS-046 @testing:T3', async () => {
    render(<ThreeDViewport />);
    await waitFor(() => expect(document.querySelector('[data-orientation="L"]')).toBeTruthy());
    fireEvent.click(document.querySelector('[data-orientation="L"]') as Element);
    expect(mocks.setViewDirection).toHaveBeenLastCalledWith('L');
  });

  it('has no button on the picture; its menu holds Maximize View and the settings @links:SRS-028 @testing:T13', () => {
    render(<ThreeDViewport />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    openMenu();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Maximize View', 'A', 'P', 'L', 'R', 'S', 'I', 'Off', 'Skin', 'Bone', 'Reset view', 'Refresh 3D']);
  });

  it('offers a manual refresh path when the scene needs rebuilding @links:SRS-029 @testing:T6', async () => {
    render(<ThreeDViewport />);

    const callsBefore = mocks.renderSnapshot.mock.calls.length;
    choose('Refresh 3D');

    await waitFor(() => {
      expect(mocks.renderSnapshot.mock.calls.length).toBeGreaterThan(callsBefore);
    });
  });

  it('surfaces the underlying error message when 3D rendering throws', async () => {
    mocks.renderSnapshot.mockImplementation(async () => {
      throw new Error('vtk blew up');
    });

    render(<ThreeDViewport />);

    await waitFor(() => {
      expect(screen.getByText(/3D rendering failed for series .*: vtk blew up/i)).toBeTruthy();
    });
  });

  it('aborts the in-flight snapshot when the viewport unmounts mid-render @links:SRS-029 @testing:T7', async () => {
    // The async renderSnapshot path holds onto the AbortSignal between
    // structures and before the final renderWindow.render(); the cleanup in
    // ThreeDViewport must call abort.abort() so that signal is observed when
    // the user navigates away or switches series mid-flight.
    type SnapshotResult = { structureCount: number; ctReady: boolean };
    let receivedSignal: AbortSignal | undefined;
    const resolvers: Array<(result: SnapshotResult) => void> = [];
    mocks.renderSnapshot.mockImplementation((_snapshot: unknown, options?: { signal?: AbortSignal }) => {
      receivedSignal = options?.signal;
      return new Promise<SnapshotResult>((resolve) => {
        resolvers.push(resolve);
      });
    });

    const { unmount } = render(<ThreeDViewport />);

    // Wait for the deferred snapshot to actually fire (requestIdleCallback /
    // setTimeout fall-back happens after React commits).
    await waitFor(() => {
      expect(receivedSignal).toBeDefined();
    });

    expect(receivedSignal?.aborted).toBe(false);

    unmount();

    expect(receivedSignal?.aborted).toBe(true);

    // Resolve the deferred mock so the dangling promise doesn't leak across
    // tests; the component is gone, so the result is ignored.
    for (const resolve of resolvers) resolve({ structureCount: 0, ctReady: false });
  });

  it('offers the CT as skin, bone or not at all once its voxels are there @links:SRS-028 @testing:T11', async () => {
    mocks.renderSnapshot.mockImplementation(async (snapshot) => ({ structureCount: snapshot.structures.length, ctReady: false }));
    const { unmount } = render(<ThreeDViewport />);
    await waitFor(() => expect(screen.getByText(/1 visible structure/i)).toBeTruthy());
    openMenu();
    expect(button('Bone').disabled).toBe(true);
    unmount();

    mocks.renderSnapshot.mockImplementation(async (snapshot) => ({ structureCount: snapshot.structures.length, ctReady: true }));
    render(<ThreeDViewport />);
    openMenu();
    await waitFor(() => expect(button('Bone').disabled).toBe(false));
    expect(button('Skin').getAttribute('aria-pressed')).toBe('true');
    for (const [name, surface] of [['Bone', 'bone'], ['Off', 'off'], ['Skin', 'skin']]) {
      choose(name);
      await waitFor(() => expect(mocks.setCTSurface).toHaveBeenLastCalledWith(surface));
      openMenu();
      expect(button(name).getAttribute('aria-pressed')).toBe('true');
    }
  });

  it('draws a body outline see-through and the other structures as before @links:SRS-028 @testing:T12', async () => {
    const [set] = useStructureStore.getState().structureSets;
    const body = { ...set.structures[0], id: 'body', name: 'BODY', type: 'EXTERNAL' as const };
    useStructureStore.setState({ structureSets: [{ ...set, structures: [set.structures[0], body] }] });
    render(<ThreeDViewport />);
    await waitFor(() => expect(mocks.renderSnapshot).toHaveBeenCalled());
    const { structures } = mocks.renderSnapshot.mock.calls[0][0];
    expect(structures.map((layer: { opacity?: number }) => layer.opacity)).toEqual([undefined, 0.15]);
  });

  it('draws the isodose level chosen, in the dose and colour of the planar views @links:SRS-028 @testing:T10', async () => {
    render(<ThreeDViewport />);
    const levels = () => { openMenu(); return screen.queryByRole('group', { name: 'Isodose surface' }); };
    expect(levels()).toBeNull();

    const grid = makeTestGrid({ dose: () => 60 });
    act(() => useDoseStore.getState().setGrid(grid));
    expect(mocks.setIsodose).toHaveBeenLastCalledWith(null);
    expect([...(levels()?.querySelectorAll('button') ?? [])].map((o) => o.textContent)).toEqual(['✓None', '95% · 57.00 Gy', '80% · 48.00 Gy', '50% · 30.00 Gy', '30% · 18.00 Gy']);
    choose('80% · 48.00 Gy');
    // The second level is #ff9500 in the legend of the planar views.
    expect(mocks.setIsodose).toHaveBeenLastCalledWith({ grid, levelGy: 48, colour: [255, 149, 0] });
    expect(screen.getByText(/80% · 48.00 Gy/)).toBeTruthy();
    act(() => useDoseStore.getState().setReferenceDoseGy(50));
    expect(mocks.setIsodose).toHaveBeenLastCalledWith({ grid, levelGy: 40, colour: [255, 149, 0] });

    mocks.setIsodose.mockReturnValueOnce(false);
    act(() => useDoseStore.getState().setReferenceDoseGy(100));
    expect(screen.getByText(/No dose at the chosen isodose level/)).toBeTruthy();

    act(() => useDoseStore.getState().setIsodoseLevels([90]));
    expect(mocks.setIsodose).toHaveBeenLastCalledWith(null);
    act(() => useDoseStore.getState().clear());
    expect(levels()).toBeNull();
  });

  it('offers no isodose surface for a difference of two doses @links:SRS-028 @testing:T10', () => {
    render(<ThreeDViewport />);
    act(() => useDoseStore.getState().setGrid({ ...makeTestGrid(), derived: { operation: 'difference', firstLabel: 'a', secondLabel: 'b' } as never }));
    openMenu();
    expect(screen.queryByRole('group', { name: 'Isodose surface' })).toBeNull();
  });

  it('draws the beams the planar views draw, from the entry side to the isocenter, and hides them with those @links:SRS-066 @testing:T6', async () => {
    const [series] = useVolumeStore.getState().loadedSeries;
    useVolumeStore.setState({ loadedSeries: [{ ...series, series: { ...series.series, patientPosition: 'HFS' } }] });
    const beam = (name: string, more: Partial<RtPlanBeam>): RtPlanBeam => ({
      number: 1, name, radiationType: 'PHOTON', deliveryType: 'TREATMENT', machine: 'M', energy: 6, gantryStart: 0, gantryStop: null, rotation: null,
      collimator: 0, couch: 0, isocenter: [2, 3, 4], patientPosition: 'HFS', tableTopRotated: false, couchMoves: false,
      sourceAxisDistance: 1000, limitingDevices: [], controlPoints: [], finalMetersetWeight: 1, accessories: [], ...more,
    });
    render(<ThreeDViewport />);
    act(() => useDoseStore.getState().setPlan({ status: 'loaded', plan: {
      sopInstanceUID: 'plan', label: 'P', name: '', intent: '', approvalStatus: '', frameOfReferenceUID: null, referencedStructureSetSopInstanceUID: null,
      targets: [], fractionGroups: [], beams: [beam('AP', {}), beam('LLAT', { gantryStart: 90 }), beam('Couch', { tableTopRotated: true })],
    } }));

    const drawn = () => [...document.querySelectorAll('[data-beam]')].map((g) => g.getAttribute('data-beam'));
    expect(drawn()).toEqual(['AP', 'LLAT']);
    // Half the diagonal of the 4 x 4 x 4 mm images; anterior is -y, the patient's left +x.
    const reach = Math.sqrt(48) / 2;
    const [ap, llat] = mocks.projectSegment.mock.calls.slice(-2);
    expect(ap[0][0]).toBeCloseTo(2);
    expect(ap[0][1]).toBeCloseTo(3 - reach);
    expect(llat[0][0]).toBeCloseTo(2 + reach);
    expect(ap[1]).toEqual([2, 3, 4]);
    const circle = document.querySelector('[data-beam="AP"] circle');
    expect([circle?.getAttribute('cx'), circle?.getAttribute('cy')]).toEqual(['102', '103']);

    act(() => useDoseStore.getState().setShowBeams(false));
    expect(drawn()).toEqual([]);
  });

  it('draws the chosen beam as its field at the step chosen, from the entry side to the isocenter, and the others by their axes @links:SRS-077 @testing:T7', () => {
    const [series] = useVolumeStore.getState().loadedSeries;
    useVolumeStore.setState({ loadedSeries: [{ ...series, series: { ...series.series, patientPosition: 'HFS' } }] });
    const jaws = { ASYMX: [-10, 20], ASYMY: [-5, 15] };
    const arc = testBeam({ name: 'Arc', number: 2, rotation: 'CW', gantryStart: 270, gantryStop: 90, controlPoints: [270, 0, 90].map((gantry, i) => testPoint({ gantry, metersetWeight: i / 2, positions: jaws })) });
    render(<ThreeDViewport />);
    act(() => useDoseStore.getState().setPlan({ status: 'loaded', plan: {
      sopInstanceUID: 'plan', label: 'P', name: '', intent: '', approvalStatus: '', frameOfReferenceUID: null, referencedStructureSetSopInstanceUID: null,
      targets: [], fractionGroups: [], beams: [testBeam({ name: 'AP' }), arc],
    } }));
    const drawn = () => [...document.querySelectorAll('[data-beam]')].map((g) => [g.getAttribute('data-beam'), g.getAttribute('data-chosen')]);
    expect(drawn()).toEqual([['Arc start', 'false'], ['Arc stop', 'false'], ['AP', 'true']]);

    mocks.projectSegment.mockClear();
    act(() => useDoseStore.getState().setBeamView({ planUID: 'plan', beam: 1, step: 1 }));
    expect(drawn()).toEqual([['AP', 'false'], ['Arc', 'true']]);
    expect(screen.getByTestId('beam-field').getAttribute('d')?.match(/M/g)).toHaveLength(12);
    // At gantry 0 the frame at the isocenter has the patient's left (+x) at the right of the field and the head (+z) at its top.
    const corners = mocks.projectSegment.mock.calls.slice(-8, -4).map(([from]) => from.map((v: number) => Math.round(v)));
    expect(corners).toEqual([[-10, 0, -5], [20, 0, -5], [20, 0, 15], [-10, 0, 15]]);
  });
});
