// vtk.js ships these modules without a public .d.ts in the version we use.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-expect-error
import vtkPolyDataNormals from '@kitware/vtk.js/Filters/Core/PolyDataNormals';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-expect-error
import vtkWindowedSincPolyDataFilter from '@kitware/vtk.js/Filters/General/WindowedSincPolyDataFilter';
import type vtkPolyData from '@kitware/vtk.js/Common/DataModel/PolyData';

type PolyData = ReturnType<typeof vtkPolyData.newInstance>;

/**
 * The surface of a voxel mask without the steps between its voxels and slices, with normals for its
 * shading. The windowed sinc filter keeps the volume, which averaging the points would shrink.
 */
export function smoothSurface(surface: PolyData): PolyData {
  const smoothing = vtkWindowedSincPolyDataFilter.newInstance({
    numberOfIterations: 20,
    passBand: 0.05,
    normalizeCoordinates: 1,
    nonManifoldSmoothing: 1,
    boundarySmoothing: 0,
  });
  smoothing.setInputData(surface);
  const normals = vtkPolyDataNormals.newInstance();
  normals.setInputData(smoothing.getOutputData());
  const result: PolyData = normals.getOutputData();
  smoothing.delete();
  normals.delete();
  return result;
}
