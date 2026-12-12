import { beforeEach, describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import StatusBar from './StatusBar';
import { useStructureStore } from '../../core/store/structureStore';
import { useUIStore } from '../../core/store/uiStore';
import { useVolumeStore, type LoadedSeries } from '../../core/store/volumeStore';
import { useAxialSliceStore } from '../../core/store/axialSliceStore';

function makeLoadedSeries(): LoadedSeries {
  return {
    seriesUID: 'series-1',
    cornerstoneVolumeId: 'volume-1',
    volume: {
      seriesUID: 'series-1',
      dimensions: [1, 1, 3],
      spacing: [1, 1, 1],
      origin: [0, 0, 0],
      directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      pixelData: new Float32Array(0),
      windowCenter: 40,
      windowWidth: 400,
    },
    patient: {
      id: 'patient-1',
      mrn: 'MRN-1',
      name: { given: 'Jane', family: 'Doe' },
      dateOfBirth: '',
      studies: [],
    },
    study: {
      studyInstanceUID: 'study-1',
      studyDate: '20260411',
      series: [],
    },
    series: {
      seriesInstanceUID: 'series-1',
      seriesDescription: 'Planning CT',
      modality: 'CT',
      instances: [
        { sopInstanceUID: 'sop-1', instanceNumber: 1 },
        { sopInstanceUID: 'sop-2', instanceNumber: 2 },
        { sopInstanceUID: 'sop-3', instanceNumber: 3 },
      ],
    },
  };
}

beforeEach(() => {
  useUIStore.setState({
    activeTool: 'none',
    brushSizeMm: 10,
    activeViewport: null,
  });
  useVolumeStore.setState({
    loadedSeries: [],
    activeSeriesUID: null,
    isLoading: false,
    loadError: null,
  });
  useStructureStore.setState({
    repositoryDirtySeriesUIDs: [],
  });
  useAxialSliceStore.setState({ current: null, frames: [] });
});

/** Frames in series image order, the first at firstZ and each next one step mm further. */
function frames(count: number, firstZ: number, step: number) {
  return Array.from({ length: count }, (_, i) => ({ sopInstanceUID: `sop-${i + 1}`, sliceLocation: firstZ + i * step }));
}

function showAxial(index: number, list: ReturnType<typeof frames>) {
  const frame = list[index];
  useAxialSliceStore.setState({
    current: { sopInstanceUID: frame.sopInstanceUID, slicePosition: frame.sliceLocation, tolerance: 0.5 },
    frames: list,
  });
}

describe('StatusBar slice @links:SRS-057', () => {
  it('@testing:T1 shows the axial slice number in series order and its position, and follows a scroll', () => {
    const list = frames(12, 6, 2);
    showAxial(6, list);
    render(<StatusBar />);
    expect(screen.getByText('7/12 · 18.0 mm')).toBeTruthy();

    act(() => showAxial(7, list));
    expect(screen.getByText('8/12 · 20.0 mm')).toBeTruthy();
  });

  it('@testing:T2 numbers by image order, not by the sign of the position', () => {
    const list = frames(5, 40, -10);
    showAxial(1, list);
    render(<StatusBar />);
    expect(screen.getByText('2/5 · 30.0 mm')).toBeTruthy();
  });

  it('@testing:T3 shows a dash when no series is loaded', () => {
    render(<StatusBar />);
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('@testing:T4 shows no HU, X,Y,Z, FPS or GPU field', () => {
    render(<StatusBar />);
    for (const label of ['hu', 'x,y,z', 'fps', 'gpu']) {
      expect(screen.queryByText(label)).toBeNull();
    }
  });

  it('matches the shown image by position when its instance is not among the frames', () => {
    const list = frames(3, 0, 3);
    useAxialSliceStore.setState({
      current: { sopInstanceUID: 'other', slicePosition: 3.2, tolerance: 0.5 },
      frames: list,
    });
    render(<StatusBar />);
    expect(screen.getByText('2/3 · 3.2 mm')).toBeTruthy();
  });
});

describe('Axial slice indication @links:SYS-002', () => {
  it('@testing:T8 the shown slice number and position follow the image the axial view displays', () => {
    const list = frames(4, -45.5, 2.5);
    showAxial(0, list);
    render(<StatusBar />);
    expect(screen.getByText('1/4 · -45.5 mm')).toBeTruthy();

    act(() => showAxial(3, list));
    expect(screen.getByText('4/4 · -38.0 mm')).toBeTruthy();
  });
});

describe('StatusBar', () => {
  it('shows compact global viewport status', () => {
    render(<StatusBar />);

    expect(screen.getAllByText('n/a').length).toBe(2);
    expect(screen.queryByText('repo')).toBeNull();
    expect(screen.queryByText('synced')).toBeNull();
  });

  it('shows no active tool after the tool is toggled off', () => {
    useUIStore.setState({ activeTool: 'none', activeViewport: 'AXIAL' });

    render(<StatusBar />);

    expect(screen.getAllByText('n/a').length).toBe(1);
  });

  it('leaves the repository sync state to the context bar', () => {
    useVolumeStore.setState({
      loadedSeries: [makeLoadedSeries()],
      activeSeriesUID: 'series-1',
    });
    useStructureStore.setState({
      repositoryDirtySeriesUIDs: ['series-1'],
    });

    render(<StatusBar />);

    expect(screen.queryByText('unsynced')).toBeNull();
  });

  it('shows the brush size in mm only for brush-like tools', () => {
    useUIStore.setState({
      activeTool: 'brush',
      brushSizeMm: 12,
      activeViewport: 'AXIAL',
    });

    render(<StatusBar />);

    expect(screen.getByText('Brush')).toBeTruthy();
    expect(screen.getByText('12 mm')).toBeTruthy();
    expect(screen.getByText('AXIAL')).toBeTruthy();
  });
});
