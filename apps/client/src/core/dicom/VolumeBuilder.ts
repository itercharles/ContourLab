import type { Volume } from '@contourlab/shared-types';
import type { ParsedInstance, ParsedSeries } from './DicomLoader';
import type { LoadedSeries } from '../store/volumeStore';
import { cornerstoneInit } from '../rendering/cornerstoneInit';
import { logClientDebug } from '../debug/clientDebugLog';
import { addUserActivity } from '../store/activityStore';
import { DicomMetadataStore } from './DicomMetadataStore';
import { SeriesGeometryError, validateSeriesGeometry } from './seriesGeometry';
import { layOutSlices } from './sliceGrid';

type ImageLoader = typeof import('@cornerstonejs/dicom-image-loader');

/** Another image id for the same image, so that it can stand on a second plane. */
function imageIdForPlane({ wadors, wadouri }: ImageLoader, instance: ParsedInstance, plane: number): string {
  if (instance.file) return wadouri.fileManager.add(instance.file);
  const imageId = `${instance.imageId}?plane=${plane}`; // the server ignores the query
  wadors.metaDataManager.add(imageId, wadors.metaDataManager.get(instance.imageId));
  return imageId;
}

/**
 * The image ids of the volume's planes. Cornerstone spaces them evenly, so on a series with uneven
 * spacing planes are added that show the nearest slice again, and every slice lies at its own position.
 */
async function layOutPlanes(instances: ParsedInstance[]): Promise<{ imageIds: string[]; planeSlicePositions?: number[] }> {
  const own = instances.map((instance) => instance.imageId);
  const positions = own.map((imageId) => DicomMetadataStore.getImageMetadata(imageId)?.imagePositionPatient[2] ?? Number.NaN);
  const grid = positions.every(Number.isFinite) ? layOutSlices(positions) : null;
  if (!grid || grid.planes.length === instances.length) return { imageIds: own };

  const ownPlane = new Map<number, number>();
  grid.sliceOfPlane.forEach((slice, plane) => {
    const chosen = ownPlane.get(slice);
    if (chosen === undefined || Math.abs(grid.planes[plane] - positions[slice]) < Math.abs(grid.planes[chosen] - positions[slice])) {
      ownPlane.set(slice, plane);
    }
  });
  const loader = await import('@cornerstonejs/dicom-image-loader');
  const imageIds = grid.sliceOfPlane.map((slice, plane) => {
    if (ownPlane.get(slice) === plane) return own[slice];
    const imageId = imageIdForPlane(loader, instances[slice], plane);
    const source = DicomMetadataStore.getImageMetadata(own[slice]);
    if (source) {
      const [x, y] = source.imagePositionPatient;
      DicomMetadataStore.setImageMetadata(imageId, { ...source, imagePositionPatient: [x, y, grid.planes[plane]], sliceLocation: grid.planes[plane] });
    }
    return imageId;
  });
  return { imageIds, planeSlicePositions: grid.sliceOfPlane.map((slice) => positions[slice]) };
}

/**
 * Build a Cornerstone3D streaming volume from a parsed DICOM series.
 *
 * NOTE: createAndCacheVolume registers the volume; load() kicks off
 * background streaming of image frames. We do NOT await load() — the
 * streaming volume loader is fire-and-forget. Viewports render
 * progressively as frames arrive via events.
 */
export async function buildVolume(parsedSeries: ParsedSeries): Promise<LoadedSeries> {
  // Ensure Cornerstone3D is fully initialized before attempting to create volumes
  await cornerstoneInit();

  const { volumeLoader } = await import('@cornerstonejs/core');

  const { seriesUID, instances, metadata } = parsedSeries;

  // Refuse a series whose slices cannot be stacked faithfully, rather than load it with defaults.
  const geometry = validateSeriesGeometry(
    instances.flatMap((instance) => {
      const slice = DicomMetadataStore.getImageMetadata(instance.imageId);
      return slice ? [slice] : [];
    })
  );
  if (geometry.errors.length > 0) {
    throw new SeriesGeometryError(metadata.series.seriesDescription ?? '', geometry.errors);
  }
  for (const warning of geometry.warnings) {
    addUserActivity({
      title: 'Check the slice geometry',
      message: `${metadata.series.seriesDescription || 'This series'}: ${warning}`,
      tone: 'warning',
    });
  }

  const volumeId = `cornerstoneStreamingImageVolume:${seriesUID}`;
  const { imageIds, planeSlicePositions } = await layOutPlanes(instances);

  const volume = await volumeLoader.createAndCacheVolume(volumeId, { imageIds });

  type VoxelSource = () => Volume['pixelData'] | undefined;
  const csVolume = volume as {
    dimensions: [number, number, number];
    spacing: [number, number, number];
    origin: [number, number, number];
    direction: number[];
    windowCenter?: number;
    windowWidth?: number;
    loadStatus?: { loaded?: boolean };
    getScalarData?: VoxelSource;
    voxelManager?: {
      getScalarData?: VoxelSource;
      getCompleteScalarDataArray?: VoxelSource;
    };
  };

  // getScalarData throws "No scalar data available" for volumes whose frames are
  // cached per image; the voxel manager can still assemble the complete array.
  const readVoxels = (): Volume['pixelData'] | null => {
    const sources: Array<[string, VoxelSource | undefined]> = [
      ['getScalarData', csVolume.getScalarData?.bind(csVolume)],
      ['voxelManager.getScalarData', csVolume.voxelManager?.getScalarData?.bind(csVolume.voxelManager)],
      [
        'voxelManager.getCompleteScalarDataArray',
        csVolume.voxelManager?.getCompleteScalarDataArray?.bind(csVolume.voxelManager),
      ],
    ];
    for (const [name, read] of sources) {
      if (!read) continue;
      try {
        const voxels = read();
        if (voxels && voxels.length > 0) return voxels;
      } catch (error) {
        if (import.meta.env.DEV) {
          logClientDebug(
            'VolumeBuilder',
            `voxels uid=${seriesUID} ${name} failed: ${error instanceof Error ? error.message : String(error)}`
          );
        }
      }
    }
    return null;
  };

  // Cornerstone streams the slices in the background and does not always call the
  // load() callback, so the voxels are read when first asked for after the volume
  // reports loaded, then kept.
  let voxels: Volume['pixelData'] = new Float32Array(0);
  const sharedVolume: Volume = {
    seriesUID,
    dimensions: csVolume.dimensions,
    spacing: csVolume.spacing,
    origin: csVolume.origin,
    directionCosines: csVolume.direction,
    // Cornerstone may count the planes from the other end (feet first).
    ...(planeSlicePositions
      ? { planeSlicePositions: csVolume.direction[8] < 0 ? [...planeSlicePositions].reverse() : planeSlicePositions }
      : {}),
    get pixelData(): Volume['pixelData'] {
      if (voxels.length === 0 && csVolume.loadStatus?.loaded !== false) {
        const read = readVoxels();
        if (read) voxels = read;
      }
      return voxels;
    },
    set pixelData(next: Volume['pixelData']) {
      voxels = next;
    },
    windowCenter: csVolume.windowCenter ?? 40,
    windowWidth: csVolume.windowWidth ?? 400,
  };

  // Diagnostic logs are useful when triaging direction / spacing / streaming
  // issues but are noise during steady-state operation. Gate behind DEV so
  // the production debug-log ring buffer doesn't fill with metadata that's
  // already in the volume store.
  if (import.meta.env.DEV) {
    logClientDebug(
      'VolumeBuilder',
      `geometry uid=${seriesUID} dims=${csVolume.dimensions.join('x')} ` +
        `origin=[${csVolume.origin.map((v) => v.toFixed(2)).join(',')}] ` +
        `spacing=[${csVolume.spacing.map((v) => v.toFixed(3)).join(',')}] ` +
        `direction=[${csVolume.direction.map((v) => v.toFixed(3)).join(',')}]`
    );
  }

  // Fire-and-forget: streaming loads frames in the background. When the load
  // callback does fire, the wall-clock since createAndCacheVolume returned is the
  // network fetch + parse time on a cold load — the dominant slice of "patient
  // load" that's NOT 3D rendering. Gated to DEV for the same reason as above.
  const loadStartedAt = performance.now();
  (volume as { load: (callback?: () => void) => void }).load(() => {
    if (import.meta.env.DEV) {
      logClientDebug(
        'VolumeBuilder',
        `streaming-loaded uid=${seriesUID} ms=${Math.round(performance.now() - loadStartedAt)} ` +
          `imageIds=${imageIds.length}`
      );
    }
  });

  return {
    seriesUID,
    cornerstoneVolumeId: volumeId,
    volume: sharedVolume,
    patient: metadata.patient,
    study: metadata.study,
    series: metadata.series,
  };
}
