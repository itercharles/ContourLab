// vtk.js ships this module without a public .d.ts in the version we use.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-expect-error
import vtkImageMarchingCubes from '@kitware/vtk.js/Filters/General/ImageMarchingCubes';
import vtkDataArray from '@kitware/vtk.js/Common/Core/DataArray';
import vtkImageData from '@kitware/vtk.js/Common/DataModel/ImageData';
import type { DoseGrid } from '@contourlab/shared-types';

export interface SurfaceMesh {
  /** Patient (LPS) coordinates in mm, three per point. */
  points: Float32Array;
  normals: Float32Array;
  /** vtk cells: 3, a, b, c for each triangle. */
  polys: Uint32Array;
}

/** First and last index per axis of the voxels at or above the level, with one voxel around them inside the grid. */
function extentAtLeast({ dimensions: [nx, ny, nz], doseGy }: DoseGrid, levelGy: number): [number, number][] | null {
  const low = [nx, ny, nz];
  const high = [-1, -1, -1];
  let index = 0;
  for (let k = 0; k < nz; k += 1) {
    for (let j = 0; j < ny; j += 1) {
      for (let i = 0; i < nx; i += 1, index += 1) {
        if (doseGy[index] < levelGy) continue;
        if (i < low[0]) low[0] = i;
        if (i > high[0]) high[0] = i;
        if (j < low[1]) low[1] = j;
        if (j > high[1]) high[1] = j;
        if (k < low[2]) low[2] = k;
        if (k > high[2]) high[2] = k;
      }
    }
  }
  if (high[0] < 0) return null;
  return [nx, ny, nz].map((n, axis) => [Math.max(0, low[axis] - 1), Math.min(n - 1, high[axis] + 1)]);
}

/**
 * The surface where the dose equals the level, in patient coordinates, or null when there is none (SRS-029).
 * Marching cubes runs on voxel indices and each point is then placed with the grid's own directions,
 * spacing and frame offsets, so rotated grids and uneven or decreasing offsets are handled. Where the
 * level reaches the edge of the grid the surface is left open: nothing is known about the dose beyond it.
 */
export function isodoseSurface(grid: DoseGrid, levelGy: number): SurfaceMesh | null {
  const extent = levelGy > 0 ? extentAtLeast(grid, levelGy) : null;
  if (!extent) return null;
  const [[i0, i1], [j0, j1], [k0, k1]] = extent;
  const size: [number, number, number] = [i1 - i0 + 1, j1 - j0 + 1, k1 - k0 + 1];
  if (size.some((n) => n < 2)) return null;
  const [nx, ny] = grid.dimensions;
  const values = new Float32Array(size[0] * size[1] * size[2]);
  for (let k = 0; k < size[2]; k += 1) {
    for (let j = 0; j < size[1]; j += 1) {
      const from = (k + k0) * nx * ny + (j + j0) * nx + i0;
      values.set(grid.doseGy.subarray(from, from + size[0]), (k * size[1] + j) * size[0]);
    }
  }

  const image = vtkImageData.newInstance();
  image.setDimensions(...size);
  image.setSpacing([1, 1, 1]);
  image.setOrigin([0, 0, 0]);
  image.getPointData().setScalars(vtkDataArray.newInstance({ name: 'dose', values, numberOfComponents: 1 }));
  const filter = vtkImageMarchingCubes.newInstance({ contourValue: levelGy, computeNormals: true, mergePoints: true });
  filter.setInputData(image);
  filter.update();
  const output = filter.getOutputData();
  const indexPoints: Float32Array = output.getPoints().getData();
  const indexNormals: Float32Array = output.getPointData().getNormals().getData();
  const polys = Uint32Array.from(output.getPolys().getData() as ArrayLike<number>);
  filter.delete();
  image.delete();
  if (polys.length === 0) return null;

  const { origin, rowDirection: r, columnDirection: c, pixelSpacing, frameOffsets } = grid;
  const n = [r[1] * c[2] - r[2] * c[1], r[2] * c[0] - r[0] * c[2], r[0] * c[1] - r[1] * c[0]];
  const points = new Float32Array(indexPoints.length);
  const normals = new Float32Array(indexNormals.length);
  for (let p = 0; p < points.length; p += 3) {
    const x = (indexPoints[p] + i0) * pixelSpacing[1];
    const y = (indexPoints[p + 1] + j0) * pixelSpacing[0];
    const frame = indexPoints[p + 2] + k0;
    const below = Math.min(Math.floor(frame), frameOffsets.length - 2);
    const step = frameOffsets[below + 1] - frameOffsets[below];
    const z = frameOffsets[below] + (frame - below) * step;
    // A normal scales with the inverse of the spacing.
    const u = indexNormals[p] / pixelSpacing[1];
    const v = indexNormals[p + 1] / pixelSpacing[0];
    const w = indexNormals[p + 2] / step;
    const length = Math.hypot(u, v, w) || 1;
    for (let a = 0; a < 3; a += 1) {
      points[p + a] = origin[a] + r[a] * x + c[a] * y + n[a] * z;
      normals[p + a] = (r[a] * u + c[a] * v + n[a] * w) / length;
    }
  }
  return { points, normals, polys };
}
