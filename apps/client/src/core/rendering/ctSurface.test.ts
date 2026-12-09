import { describe, expect, it } from 'vitest';
import vtkDataArray from '@kitware/vtk.js/Common/Core/DataArray';
import vtkImageData from '@kitware/vtk.js/Common/DataModel/ImageData';
// vtk.js ships this module without a public .d.ts in the version we use.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-expect-error
import vtkImageMarchingCubes from '@kitware/vtk.js/Filters/General/ImageMarchingCubes';
import type { Volume } from '@contourlab/shared-types';
import { downsampleVolume, hasLoadedVoxels } from './threeDGeometry';

// Head and shoulders, 64x64x48 at 4 mm: air -1000, tissue 40 HU.
function phantom(pixelData?: Volume['pixelData']): Volume {
  const [nx, ny, nz] = [64, 64, 48];
  const voxels = new Int16Array(nx * ny * nz).fill(-1000);
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const head = ((i - 32) / 14) ** 2 + ((j - 28) / 18) ** 2 + ((k - 30) / 14) ** 2 <= 1;
        const shoulders = k < 12 && Math.abs(i - 32) < 30 && j > 20 && j < 40;
        if (head || shoulders) voxels[k * nx * ny + j * nx + i] = 40;
      }
    }
  }
  return {
    seriesUID: 'phantom',
    dimensions: [nx, ny, nz],
    spacing: [4, 4, 4],
    origin: [-128, -128, 0],
    directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    pixelData: pixelData ?? voxels,
    windowCenter: 40,
    windowWidth: 400,
  };
}

// Same pipeline as createCTActor: stride 4, signed spacing, contour -400.
function ctSurfacePolygonValues(volume: Volume): number {
  const grid = downsampleVolume(volume, 4);
  const image = vtkImageData.newInstance();
  image.setDimensions(...grid.dimensions);
  image.setSpacing([grid.spacing[0], -grid.spacing[1], -grid.spacing[2]]);
  image.setOrigin(grid.origin);
  image.getPointData().setScalars(
    vtkDataArray.newInstance({ name: 'ct-scalars', values: grid.pixelData, numberOfComponents: 1 })
  );
  const marchingCubes = vtkImageMarchingCubes.newInstance({
    contourValue: -400,
    computeNormals: true,
    mergePoints: true,
  });
  marchingCubes.setInputData(image);
  marchingCubes.update();
  return marchingCubes.getOutputData().getPolys().getNumberOfValues();
}

describe('CT surface from the loaded voxels', () => {
  it('@links:SRS-028 @testing:T5 gives a CT surface with triangles from loaded voxels and none from the empty array streaming starts with', () => {
    const loaded = phantom();
    const unloaded = phantom(new Float32Array(0));

    expect(hasLoadedVoxels(loaded)).toBe(true);
    expect(ctSurfacePolygonValues(loaded)).toBeGreaterThan(0);

    expect(hasLoadedVoxels(unloaded)).toBe(false);
    expect(ctSurfacePolygonValues(unloaded)).toBe(0);
  });
});
