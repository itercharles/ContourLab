import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import ImageViewer from './ImageViewer';
import { imagesPending, useVolumeStore, type LoadedSeries } from '../../core/store/volumeStore';

const mocks = vi.hoisted(() => ({ setup: vi.fn(), setVolume: vi.fn(), release: vi.fn() }));

vi.mock('../../core/dicom/volumeRelease', () => ({ releaseOtherPatients: mocks.release }));

vi.mock('../../core/rendering/ViewportManager', () => ({
  ViewportManager: {
    init: vi.fn().mockResolvedValue(undefined),
    getRenderingEngine: vi.fn(() => undefined),
    enableElement: vi.fn().mockResolvedValue(undefined),
    setVolume: mocks.setVolume,
    setWindowLevel: vi.fn(),
    resize: vi.fn(),
    destroy: vi.fn(),
  },
}));
vi.mock('../../core/rendering/MPRController', () => ({
  VIEWPORT_IDS: { AXIAL: 'viewport-axial', SAGITTAL: 'viewport-sagittal', CORONAL: 'viewport-coronal' },
  MPRController: { setup: mocks.setup, enableCrosshairs: vi.fn().mockResolvedValue(undefined), destroy: vi.fn() },
}));
vi.mock('./ContourOverlay', () => ({ default: () => null }));
vi.mock('./ToolOptions', () => ({ default: () => null }));
vi.mock('./ThreeDViewport', () => ({ default: () => null }));

const series = (id: string) =>
  ({ seriesUID: id, cornerstoneVolumeId: `vol-${id}`, volume: {}, series: { instances: [] } }) as unknown as LoadedSeries;

/** What each view shows: the volume whose setVolume finished last. */
const shown: Record<string, string> = {};
const settle = () => act(async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); });

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  Object.keys(shown).forEach((key) => delete shown[key]);
  mocks.release.mockReset().mockResolvedValue(undefined);
  mocks.setup.mockReset().mockResolvedValue(undefined);
  mocks.setVolume.mockReset().mockImplementation(async (viewport: string, volume: string) => { shown[viewport] = volume; });
  useVolumeStore.setState({ loadedSeries: [series('a'), series('b')], activeSeriesUID: null, imagesPendingSeriesUID: null });
});

const allB = { 'viewport-axial': 'vol-b', 'viewport-sagittal': 'vol-b', 'viewport-coronal': 'vol-b' };

describe('switching the image set while its images are still being put on the views @links:SRS-073', () => {
  it('never leaves the earlier image set on the views when its set-up ends last @testing:T6', async () => {
    let finishA = () => {};
    render(<ImageViewer />);
    await settle();
    mocks.setup.mockImplementation((volume: string) =>
      volume === 'vol-a' ? new Promise<void>((resolve) => { finishA = resolve; }) : Promise.resolve());

    act(() => useVolumeStore.getState().setActiveSeries('a'));
    await settle();
    act(() => useVolumeStore.getState().setActiveSeries('b'));
    await settle();
    expect(imagesPending(useVolumeStore.getState())).toBe(true);
    await act(async () => finishA());

    await waitFor(() => expect(shown).toEqual(allB));
    expect(imagesPending(useVolumeStore.getState())).toBe(false);
  });

  it('never leaves the earlier image set on the views when its volume lands last @testing:T6', async () => {
    const finishA: Array<() => void> = [];
    render(<ImageViewer />);
    await settle();
    mocks.setVolume.mockImplementation((viewport: string, volume: string) => {
      if (volume !== 'vol-a') { shown[viewport] = volume; return Promise.resolve(); }
      return new Promise<void>((resolve) => finishA.push(() => { shown[viewport] = volume; resolve(); }));
    });

    act(() => useVolumeStore.getState().setActiveSeries('a'));
    await settle();
    act(() => useVolumeStore.getState().setActiveSeries('b'));
    await settle();
    await act(async () => finishA.forEach((finish) => finish()));

    await waitFor(() => expect(shown).toEqual(allB));
  });

  it('counts as not shown from the moment the image set changes, before the views are ready @testing:T6', async () => {
    act(() => useVolumeStore.getState().addSeries(series('c')));
    expect(imagesPending(useVolumeStore.getState())).toBe(true);
    render(<ImageViewer />);
    await settle();
    expect(imagesPending(useVolumeStore.getState())).toBe(false);
  });

  it('releases the other patients when the views show the image set and not before; that does not set the views up again @testing:T10', async () => {
    const finish: Array<() => void> = [];
    render(<ImageViewer />);
    await settle();
    mocks.setVolume.mockImplementation(() => new Promise<void>((resolve) => finish.push(resolve)));
    act(() => useVolumeStore.getState().setActiveSeries('b'));
    await settle();
    expect(mocks.release).not.toHaveBeenCalled();
    await act(async () => finish.forEach((done) => done()));
    await settle();
    expect(mocks.release.mock.calls).toEqual([['b']]);

    const calls = mocks.setVolume.mock.calls.length;
    act(() => useVolumeStore.getState().removeSeries(['a']));
    await settle();
    expect(useVolumeStore.getState().loadedSeries).toHaveLength(1);
    expect(mocks.setVolume).toHaveBeenCalledTimes(calls);
  });
});
