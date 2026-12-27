import { describe, expect, it } from 'vitest';
import vtkDataArray from '@kitware/vtk.js/Common/Core/DataArray';
import vtkImageData from '@kitware/vtk.js/Common/DataModel/ImageData';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-expect-error
import vtkImageMarchingCubes from '@kitware/vtk.js/Filters/General/ImageMarchingCubes';
import { smoothSurface } from './smoothSurface';

type Mesh = Parameters<typeof smoothSurface>[0];
const SPACING = [1, 1, 3] as const;

/** Marching cubes over the mask of the voxels whose centres are inside. */
function maskSurface(half: number[], inside: (x: number, y: number, z: number) => boolean): Mesh {
  const dims = half.map((h, a) => 2 * Math.ceil(h / SPACING[a]) + 5) as [number, number, number];
  const origin = dims.map((n, a) => (-(n - 1) * SPACING[a]) / 2) as [number, number, number];
  const values = new Float32Array(dims[0] * dims[1] * dims[2]);
  let at = 0;
  for (let k = 0; k < dims[2]; k += 1) for (let j = 0; j < dims[1]; j += 1) for (let i = 0; i < dims[0]; i += 1, at += 1) {
    values[at] = inside(origin[0] + i * SPACING[0], origin[1] + j * SPACING[1], origin[2] + k * SPACING[2]) ? 1 : 0;
  }
  const image = vtkImageData.newInstance();
  image.setDimensions(...dims);
  image.setSpacing([...SPACING]);
  image.setOrigin(origin);
  image.getPointData().setScalars(vtkDataArray.newInstance({ name: 'mask', values, numberOfComponents: 1 }));
  const cubes = vtkImageMarchingCubes.newInstance({ contourValue: 0.5, mergePoints: true });
  cubes.setInputData(image);
  return cubes.getOutputData();
}

function volumeOf(mesh: Mesh): number {
  const p = mesh.getPoints().getData();
  const cells = mesh.getPolys().getData();
  let sum = 0;
  for (let c = 0; c < cells.length; c += 4) {
    const [a, b, d] = [cells[c + 1] * 3, cells[c + 2] * 3, cells[c + 3] * 3];
    sum += p[a] * (p[b + 1] * p[d + 2] - p[b + 2] * p[d + 1]) - p[a + 1] * (p[b] * p[d + 2] - p[b + 2] * p[d]) + p[a + 2] * (p[b] * p[d + 1] - p[b + 1] * p[d]);
  }
  return Math.abs(sum / 6);
}

/** Mean angle in degrees between the faces that share an edge: a step has 90. */
function meanBend(mesh: Mesh): number {
  const p = mesh.getPoints().getData();
  const cells = mesh.getPolys().getData();
  const faces = new Map<string, number[]>();
  let sum = 0;
  let count = 0;
  for (let c = 0; c < cells.length; c += 4) {
    const ids = [cells[c + 1], cells[c + 2], cells[c + 3]];
    const [a, b, d] = ids.map((id) => [p[id * 3], p[id * 3 + 1], p[id * 3 + 2]]);
    const u = b.map((v, i) => v - a[i]);
    const w = d.map((v, i) => v - a[i]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const size = Math.hypot(...n);
    if (size < 1e-9) continue;
    const unit = n.map((v) => v / size);
    ids.forEach((id, i) => {
      const next = ids[(i + 1) % 3];
      const key = id < next ? `${id}-${next}` : `${next}-${id}`;
      const other = faces.get(key);
      if (!other) { faces.set(key, unit); return; }
      sum += Math.acos(Math.min(1, Math.max(-1, unit[0] * other[0] + unit[1] * other[1] + unit[2] * other[2])));
      count += 1;
    });
  }
  return ((sum / count) * 180) / Math.PI;
}

describe('smoothSurface @links:SRS-028', () => {
  it.each([
    ['a ball of 50 mm', [25, 25, 25], (x: number, y: number, z: number) => Math.hypot(x, y, z) <= 25, 0.7],
    ['a cord of 10 mm', [5, 5, 60], (x: number, y: number, z: number) => Math.hypot(x, y) <= 5 && Math.abs(z) <= 60, 0.7],
    ['a nerve of 4 mm', [2, 2, 20], (x: number, y: number, z: number) => Math.hypot(x, y) <= 2 && Math.abs(z) <= 20, 2],
    // The nerve is two voxels wide: its mesh has no flat steps to take off, but it must not shrink away.
  ])('smooths %s, keeps its volume within 3 %% and no point moves by a slice @testing:T14', (_, half, inside, bend) => {
    const steps = maskSurface(half, inside);
    const smooth = smoothSurface(steps);
    expect(Math.abs(volumeOf(smooth) / volumeOf(steps) - 1)).toBeLessThan(0.03);
    expect(meanBend(smooth)).toBeLessThan(meanBend(steps) * bend);
    const from = steps.getPoints().getData();
    const to = smooth.getPoints().getData();
    let furthest = 0;
    for (let i = 0; i < from.length; i += 3) furthest = Math.max(furthest, Math.hypot(from[i] - to[i], from[i + 1] - to[i + 1], from[i + 2] - to[i + 2]));
    expect(furthest).toBeLessThan(SPACING[2]);
    expect(smooth.getPolys().getData().length).toBe(steps.getPolys().getData().length);
    expect(smooth.getPointData().getNormals()).toBeTruthy();
  });
});
