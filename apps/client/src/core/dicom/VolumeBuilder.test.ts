import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ParsedSeries } from './DicomLoader';
import { DicomMetadataStore, type ImageMetadata } from './DicomMetadataStore';
import { useActivityStore } from '../store/activityStore';

const createAndCacheVolume = vi.fn();

vi.mock('../rendering/cornerstoneInit', () => ({ cornerstoneInit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@cornerstonejs/core', () => ({ volumeLoader: { createAndCacheVolume } }));
const added = vi.hoisted(() => ({ wadors: vi.fn(), file: vi.fn(() => 'dicomfile:99') }));
vi.mock('@cornerstonejs/dicom-image-loader', () => ({
  wadors: { metaDataManager: { add: added.wadors, get: (imageId: string) => ({ of: imageId }) } },
  wadouri: { fileManager: { add: added.file } },
}));
vi.mock('../debug/clientDebugLog', () => ({ logClientDebug: vi.fn() }));

import { buildVolume } from './VolumeBuilder';

function imageMeta(z: number, patch: Partial<ImageMetadata> = {}): ImageMetadata {
  return {
    samplesPerPixel: 1,
    photometricInterpretation: 'MONOCHROME2',
    rows: 64,
    columns: 64,
    bitsAllocated: 16,
    bitsStored: 16,
    highBit: 15,
    pixelRepresentation: 0,
    imageOrientationPatient: [1, 0, 0, 0, 1, 0],
    imagePositionPatient: [0, 0, z],
    rowPixelSpacing: 1,
    columnPixelSpacing: 1,
    sliceThickness: 3,
    sliceLocation: z,
    frameOfReferenceUID: '1.2.3',
    modality: 'CT',
    seriesInstanceUID: 'series-1',
    transferSyntaxUID: '1.2.840.10008.1.2.1',
    ...patch,
  };
}

function seriesOf(zs: number[], patchFor: (index: number) => Partial<ImageMetadata> = () => ({})): ParsedSeries {
  const instances = zs.map((z, index) => {
    const imageId = `img-${index}`;
    DicomMetadataStore.setImageMetadata(imageId, imageMeta(z, patchFor(index)));
    return { imageId, seriesUID: 'series-1', sopInstanceUID: `sop-${index}`, instanceNumber: index + 1, sliceLocation: z };
  });
  return {
    seriesUID: 'series-1',
    instances,
    metadata: {
      patient: { id: 'p', mrn: 'p', name: { given: '', family: 'Test' }, dateOfBirth: '', studies: [] },
      study: { studyInstanceUID: 's', studyDate: '', studyDescription: '', series: [] },
      series: { seriesInstanceUID: 'series-1', seriesDescription: 'Thorax CT', modality: 'CT', instances: [] },
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  DicomMetadataStore.clearImageMetadata();
  useActivityStore.getState().clearActivities();
  createAndCacheVolume.mockResolvedValue({
    dimensions: [64, 64, 3],
    spacing: [1, 1, 3],
    origin: [0, 0, 0],
    direction: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    load: vi.fn(),
  });
});

describe('buildVolume series geometry gate @links:SRS-001 @testing:T3', () => {
  it('refuses a series with inconsistent geometry before touching Cornerstone', async () => {
    const series = seriesOf([0, 3, 6], (index) => (index === 2 ? { imageOrientationPatient: [1, 0, 0, 0, 0, -1] } : {}));

    await expect(buildVolume(series)).rejects.toThrow('Series "Thorax CT" was not loaded.');
    expect(createAndCacheVolume).not.toHaveBeenCalled();
  });

  it('refuses a series that lacks a geometry tag', async () => {
    const series = seriesOf([0, 3, 6], (index) => (index === 1 ? { missingGeometryTags: ['ImagePositionPatient'] } : {}));

    await expect(buildVolume(series)).rejects.toThrow('ImagePositionPatient');
    expect(createAndCacheVolume).not.toHaveBeenCalled();
  });

  it('loads an evenly spaced series without a warning', async () => {
    const loaded = await buildVolume(seriesOf([0, 3, 6]));

    expect(loaded.seriesUID).toBe('series-1');
    expect(createAndCacheVolume).toHaveBeenCalledTimes(1);
    expect(useActivityStore.getState().activities).toHaveLength(0);
  });

  it('loads an unevenly spaced series and tells the user', async () => {
    await buildVolume(seriesOf([0, 2.5, 5, 10]));

    expect(createAndCacheVolume).toHaveBeenCalledTimes(1);
    const [activity] = useActivityStore.getState().activities;
    expect(activity.title).toBe('Check the slice geometry');
    expect(activity.tone).toBe('warning');
    expect(activity.message).toContain('Thorax CT');
    expect(activity.message).toContain('not evenly spaced');
  });
});

describe('buildVolume with uneven slice spacing @links:SRS-001 @testing:T5', () => {
  /** Where Cornerstone puts each image: sorted by position, evenly spaced from the first to the last. */
  function planes(): Array<{ z: number; imageId: string }> {
    const { imageIds } = createAndCacheVolume.mock.calls[0][1] as { imageIds: string[] };
    const z = (imageId: string) => DicomMetadataStore.getImageMetadata(imageId)!.imagePositionPatient[2];
    const sorted = [...imageIds].sort((a, b) => z(a) - z(b));
    const step = (z(sorted[sorted.length - 1]) - z(sorted[0])) / (sorted.length - 1);
    return sorted.map((imageId, k) => ({ z: z(sorted[0]) + k * step, imageId }));
  }

  it('shows every image at its own position and the nearest image between two slices', async () => {
    const zs = [0, 2.5, 5, 7.5, 12.5, 17.5, 22.5, 27.5];
    const { volume } = await buildVolume(seriesOf(zs));

    const shown = planes().map(({ z, imageId }) => [z, zs[Number(/^img-(\d+)/.exec(imageId)![1])]]);
    expect(shown).toEqual([
      [0, 0], [2.5, 2.5], [5, 5], [7.5, 7.5], [10, 7.5], [12.5, 12.5], [15, 12.5], [17.5, 17.5], [20, 17.5], [22.5, 22.5], [25, 22.5], [27.5, 27.5],
    ]);
    expect(volume.planeSlicePositions).toEqual(shown.map(([, slice]) => slice));
  });

  it('gives an added plane the metadata of its image, and counts planes as Cornerstone does when feet first', async () => {
    createAndCacheVolume.mockResolvedValue({
      dimensions: [64, 64, 4], spacing: [1, 1, 5], origin: [0, 0, 15], direction: [1, 0, 0, 0, -1, 0, 0, 0, -1], load: vi.fn(),
    });
    const { volume } = await buildVolume(seriesOf([0, 5, 15]));

    const extra = planes()[2].imageId;
    expect(extra).toBe('img-1?plane=2');
    expect(added.wadors).toHaveBeenCalledWith(extra, { of: 'img-1' });
    expect(DicomMetadataStore.getImageMetadata(extra)).toMatchObject({ imagePositionPatient: [0, 0, 10], seriesInstanceUID: 'series-1' });
    expect(volume.planeSlicePositions).toEqual([15, 5, 5, 0]);
  });

  it('adds a local file a second time instead of asking a server for it', async () => {
    const series = seriesOf([0, 5, 15]);
    const file = new File([], 'slice.dcm');
    series.instances.forEach((instance) => { instance.file = file; });
    await buildVolume(series);
    expect(added.file).toHaveBeenCalledWith(file);
    expect(planes().map(({ imageId }) => imageId)).toEqual(['img-0', 'img-1', 'dicomfile:99', 'img-2']);
  });

  it('leaves an even series as it is', async () => {
    const { volume } = await buildVolume(seriesOf([6, 3.01, 0]));
    expect(createAndCacheVolume.mock.calls[0][1]).toEqual({ imageIds: ['img-0', 'img-1', 'img-2'] });
    expect(volume.planeSlicePositions).toBeUndefined();
  });
});

describe('buildVolume voxels @links:SRS-028 @testing:T6', () => {
  const voxels = Int16Array.from([-1000, 40, 40, -1000]);

  function csVolume(patch: Record<string, unknown>) {
    return {
      dimensions: [64, 64, 3],
      spacing: [1, 1, 3],
      origin: [0, 0, 0],
      direction: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      load: vi.fn(),
      ...patch,
    };
  }
  const throwing = () => {
    throw new Error('No scalar data available');
  };

  it('reads the complete scalar array when getScalarData throws, without the load callback', async () => {
    createAndCacheVolume.mockResolvedValue(
      csVolume({
        loadStatus: { loaded: true },
        getScalarData: throwing,
        voxelManager: { getScalarData: throwing, getCompleteScalarDataArray: () => voxels },
      })
    );

    const { volume } = await buildVolume(seriesOf([0, 3, 6]));

    expect(Array.from(volume.pixelData)).toEqual(Array.from(voxels));
  });

  it('uses getScalarData when it works', async () => {
    const getComplete = vi.fn(() => new Int16Array(0));
    createAndCacheVolume.mockResolvedValue(
      csVolume({ loadStatus: { loaded: true }, getScalarData: () => voxels, voxelManager: { getCompleteScalarDataArray: getComplete } })
    );

    const { volume } = await buildVolume(seriesOf([0, 3, 6]));

    expect(Array.from(volume.pixelData)).toEqual(Array.from(voxels));
    expect(getComplete).not.toHaveBeenCalled();
  });

  it('stays empty and reads nothing until the volume reports loaded', async () => {
    const getScalarData = vi.fn(() => voxels);
    const status = { loaded: false };
    createAndCacheVolume.mockResolvedValue(csVolume({ loadStatus: status, getScalarData }));

    const { volume } = await buildVolume(seriesOf([0, 3, 6]));

    expect(volume.pixelData.length).toBe(0);
    expect(getScalarData).not.toHaveBeenCalled();
    status.loaded = true;
    expect(Array.from(volume.pixelData)).toEqual(Array.from(voxels));
  });

  it('stays empty without throwing when every source fails', async () => {
    createAndCacheVolume.mockResolvedValue(
      csVolume({
        loadStatus: { loaded: true },
        getScalarData: throwing,
        voxelManager: { getScalarData: throwing, getCompleteScalarDataArray: throwing },
      })
    );

    const { volume } = await buildVolume(seriesOf([0, 3, 6]));

    expect(volume.pixelData.length).toBe(0);
  });

  it('reads the voxels once however often pixelData is read', async () => {
    const getComplete = vi.fn(() => voxels);
    createAndCacheVolume.mockResolvedValue(
      csVolume({ loadStatus: { loaded: true }, getScalarData: throwing, voxelManager: { getScalarData: throwing, getCompleteScalarDataArray: getComplete } })
    );

    const { volume } = await buildVolume(seriesOf([0, 3, 6]));
    void volume.pixelData;
    void volume.pixelData;
    void volume.pixelData;

    expect(getComplete).toHaveBeenCalledTimes(1);
  });
});
