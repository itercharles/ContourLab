import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { StructureSet } from '@contourlab/shared-types';
import ThreeDViewport from './ThreeDViewport';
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
  setCTVisible: vi.fn(),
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
      setCTVisible: mocks.setCTVisible,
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

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(mocks.resetCamera).toHaveBeenCalledTimes(1);
  });

  it('offers a button for each patient direction that sets the view from it @links:SYS-022 @testing:T1 @links:SRS-046 @testing:T2', () => {
    render(<ThreeDViewport />);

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
      const button = screen.getByRole('button', { name });
      expect(button.textContent).toBe(letter);
      fireEvent.click(button);
      expect(mocks.setViewDirection).toHaveBeenLastCalledWith(letter);
    }
    expect(mocks.setViewDirection).toHaveBeenCalledTimes(6);
  });

  it('disables the direction buttons with no series active @links:SRS-046 @testing:T2', () => {
    useVolumeStore.setState({ loadedSeries: [], activeSeriesUID: null });
    render(<ThreeDViewport />);

    for (const name of ['View from anterior', 'View from inferior']) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it('disables the direction buttons after a render error @links:SRS-046 @testing:T2', async () => {
    mocks.renderSnapshot.mockImplementationOnce(async () => {
      throw new Error('vtk blew up');
    });
    render(<ThreeDViewport />);

    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'View from left' }) as HTMLButtonElement).disabled).toBe(true);
    });
  });

  it('exposes explicit rotation controls @links:SYS-014 @testing:T3', async () => {
    render(<ThreeDViewport />);

    fireEvent.click(screen.getByRole('button', { name: 'Rotate left' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rotate up' }));

    expect(mocks.rotateCamera).toHaveBeenNthCalledWith(1, -15, 0);
    expect(mocks.rotateCamera).toHaveBeenNthCalledWith(2, 0, 10);
  });

  it('offers a manual refresh path when the scene needs rebuilding @links:SRS-029 @testing:T6', async () => {
    render(<ThreeDViewport />);

    const callsBefore = mocks.renderSnapshot.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh 3D' }));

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
});
