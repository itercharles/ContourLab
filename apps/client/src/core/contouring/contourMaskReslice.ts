import type { ContourSlice, Volume } from '@contourlab/shared-types';
import { nearestSliceIndex } from '../dicom/sliceGrid';
import { voxelToWorld, worldToContinuousVoxel } from '../rendering/threeDGeometry';
import type { WorldPoint } from './contourOverlayUtils';

export type MprOrientation = 'SAGITTAL' | 'CORONAL';

// Voxel axes used for the 2-D mask grid that this reslice rasterizes into.
// The "fixed" voxel axis is the one perpendicular to the MPR plane (e.g. the I
// axis for SAGITTAL on an axial scan). The remaining two axes form the (h, v)
// grid of the rasterized mask: v is always the slice (K) axis since contours
// come from axial slices, and h is the in-plane axis that varies along the
// horizontal of the MPR display.
//
// IMPORTANT: For non-axis-aligned (oblique) volumes, the world plane
// `worldAxis = planePosition` does not correspond to a single voxel column.
// This function handles the common axial case where the volume's direction is
// diagonal (each voxel basis vector is parallel to a world axis, possibly
// flipped). Picking `fixedVoxelAxis = worldAxis` is exact in that case.
export interface VoxelAxes {
  fixedVoxelAxis: 0 | 1 | 2;
  horizontalVoxelAxis: 0 | 1 | 2;
  verticalVoxelAxis: 0 | 1 | 2;
}

export function getVoxelAxes(orientation: MprOrientation): VoxelAxes {
  if (orientation === 'SAGITTAL') {
    return { fixedVoxelAxis: 0, horizontalVoxelAxis: 1, verticalVoxelAxis: 2 };
  }
  return { fixedVoxelAxis: 1, horizontalVoxelAxis: 0, verticalVoxelAxis: 2 };
}

export type Vec3 = [number, number, number];

function pointsToVoxel(points: Float32Array, volume: Volume): Vec3[] {
  const voxels: Vec3[] = [];
  for (let index = 0; index < points.length; index += 3) {
    voxels.push(
      worldToContinuousVoxel(
        [points[index], points[index + 1], points[index + 2]],
        volume
      )
    );
  }
  return voxels;
}

function getVoxelBounds(voxelPoints: Vec3[], axis: 0 | 1 | 2): [number, number] {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const point of voxelPoints) {
    const value = point[axis];
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return [min, max];
}

// Average voxel-axis value across a polygon's voxel points. Used to assign each
// axial contour to a single slice index (K) on the mask grid — voxel-space
// rasterization replaces the previous direct world-Z math, which assumed the
// K basis points in +Z and silently dropped contours on HFP / FFS scans.
function getAverageVoxelAxis(voxelPoints: Vec3[], axis: 0 | 1 | 2): number {
  let total = 0;
  for (const point of voxelPoints) total += point[axis];
  return total / voxelPoints.length;
}

function isInsideVoxelPolygon(
  voxelPoints: Vec3[],
  fixedAxis: 0 | 1 | 2,
  horizontalAxis: 0 | 1 | 2,
  fixedPosition: number,
  horizontalPosition: number
): boolean {
  let inside = false;
  const count = voxelPoints.length;
  if (count < 3) return false;

  for (let index = 0, previousIndex = count - 1; index < count; previousIndex = index, index += 1) {
    const xi = voxelPoints[index][fixedAxis];
    const yi = voxelPoints[index][horizontalAxis];
    const xj = voxelPoints[previousIndex][fixedAxis];
    const yj = voxelPoints[previousIndex][horizontalAxis];

    const intersects =
      yi > horizontalPosition !== yj > horizontalPosition &&
      fixedPosition <
        ((xj - xi) * (horizontalPosition - yi)) / (yj - yi || Number.EPSILON) + xi;
    if (intersects) inside = !inside;
  }

  return inside;
}

function makeBoundaryWorldPoint(
  axes: VoxelAxes,
  fixedVoxel: number,
  horizontalVoxel: number,
  verticalVoxel: number,
  volume: Volume
): WorldPoint {
  const voxel: Vec3 = [0, 0, 0];
  voxel[axes.fixedVoxelAxis] = fixedVoxel;
  voxel[axes.horizontalVoxelAxis] = horizontalVoxel;
  voxel[axes.verticalVoxelAxis] = verticalVoxel;
  return voxelToWorld(voxel, volume);
}

function projectBoundaryEdge(
  axes: VoxelAxes,
  fixedVoxel: number,
  hStart: number,
  vStart: number,
  hEnd: number,
  vEnd: number,
  volume: Volume,
  worldToCanvas: (point: WorldPoint) => [number, number]
): string {
  const a = makeBoundaryWorldPoint(axes, fixedVoxel, hStart, vStart, volume);
  const b = makeBoundaryWorldPoint(axes, fixedVoxel, hEnd, vEnd, volume);
  const [x1, y1] = worldToCanvas(a);
  const [x2, y2] = worldToCanvas(b);
  return `M ${x1} ${y1} L ${x2} ${y2}`;
}

// Continuous voxel position, along the axis perpendicular to the plane, of the MPR plane through
// `planePosition` (X for SAGITTAL, Y for CORONAL). For diagonal-direction volumes this is exact; for
// non-diagonal direction it assumes the other world axes coincide with the volume origin's plane,
// which is sufficient for axis-aligned axial CT data.
export function planeVoxel(volume: Volume, orientation: MprOrientation, planePosition: number): number {
  const axes = getVoxelAxes(orientation);
  const planeProbe: Vec3 = [volume.origin[0], volume.origin[1], volume.origin[2]];
  planeProbe[orientation === 'SAGITTAL' ? 0 : 1] = planePosition;
  return worldToContinuousVoxel(planeProbe, volume)[axes.fixedVoxelAxis];
}

export interface SlabMember {
  contour: ContourSlice;
  voxelPoints: Vec3[];
}

// Contours that share an axial slice, with the volume slices (kStart..kEnd) the section draws from
// them. A slice owns the rows half-way to its neighbours; the first and last extend half a slice.
// kStart > kEnd means the slab owns no row. On a series with uneven spacing (planeSlicePositions) a
// slice also owns the rows that show its image again.
export interface SliceSlab {
  kCenter: number;
  kStart: number;
  kEnd: number;
  members: SlabMember[];
}

const slabTolerance = 1e-3;

// Every contour is kept, whether or not it cuts a given plane: a contour that leaves the plane still
// occupies its slab in the K ordering, which stops a neighbour's window from reaching across a slice
// where the structure legitimately leaves the MPR plane. Callers filter by plane themselves.
export function computeSliceSlabs(contours: ContourSlice[], volume: Volume): SliceSlab[] {
  const shown = volume.planeSlicePositions;
  // The first row of each image slice; without added rows every row is a slice of its own.
  const firstRows = shown?.flatMap((position, k) => (position === shown[k - 1] ? [] : [k]));
  const slicePositions = firstRows?.map((k) => shown![k]);
  const sliceCount = firstRows?.length ?? volume.dimensions[2];
  const members: Array<SlabMember & { kCenter: number }> = [];
  for (const contour of contours) {
    if (contour.points.length < 9) continue;
    const voxelPoints = pointsToVoxel(contour.points, volume);
    if (voxelPoints.length < 3) continue;
    const kCenter = slicePositions
      ? nearestSliceIndex(slicePositions, contour.slicePosition)
      : getAverageVoxelAxis(voxelPoints, 2);
    if (!Number.isFinite(kCenter)) continue;
    members.push({ contour, voxelPoints, kCenter });
  }
  members.sort((a, b) => a.kCenter - b.kCenter);

  const groups: Array<{ kCenter: number; members: SlabMember[] }> = [];
  for (const member of members) {
    const last = groups[groups.length - 1];
    if (last && Math.abs(last.kCenter - member.kCenter) < slabTolerance) {
      last.members.push(member);
    } else {
      groups.push({ kCenter: member.kCenter, members: [member] });
    }
  }

  return groups.map((group, index) => {
    // Ties at integer midpoints belong to the lower slab, so every K row has exactly one owner.
    const prevK = index > 0 ? groups[index - 1].kCenter : group.kCenter - 0.5;
    const nextK = index < groups.length - 1 ? groups[index + 1].kCenter : group.kCenter + 0.5;
    const kStart = Math.max(0, Math.ceil((prevK + group.kCenter) / 2));
    const kEnd = Math.min(sliceCount - 1, Math.ceil((group.kCenter + nextK) / 2) - 1);
    if (!firstRows || kStart > kEnd) return { kCenter: group.kCenter, kStart, kEnd, members: group.members };
    return {
      kCenter: firstRows[group.kCenter],
      kStart: firstRows[kStart],
      kEnd: (firstRows[kEnd + 1] ?? volume.dimensions[2]) - 1,
      members: group.members,
    };
  });
}

export interface PlaneSection {
  axes: VoxelAxes;
  fixedVoxel: number;
  horizontalSize: number;
  verticalSize: number;
  // verticalIndex * horizontalSize + horizontalIndex, 1 where the structure is shown.
  mask: Uint8Array;
}

// What the sagittal or coronal view shows of a structure: for each row K, the plane section of the
// slab that owns it. Polygons of one slab combine even-odd, so a contour inside another is a hole,
// as everywhere else the contours are read.
export function buildPlaneSection(
  volume: Volume,
  contours: ContourSlice[],
  orientation: MprOrientation,
  planePosition: number
): PlaneSection | null {
  const axes = getVoxelAxes(orientation);
  const horizontalSize = volume.dimensions[axes.horizontalVoxelAxis];
  const verticalSize = volume.dimensions[axes.verticalVoxelAxis];
  if (horizontalSize <= 0 || verticalSize <= 0) return null;

  const fixedVoxel = planeVoxel(volume, orientation, planePosition);
  const mask = new Uint8Array(horizontalSize * verticalSize);

  for (const slab of computeSliceSlabs(contours, volume)) {
    if (slab.kStart > slab.kEnd) continue;

    const polygons: Vec3[][] = [];
    let hMin = Infinity;
    let hMax = -Infinity;
    for (const { voxelPoints } of slab.members) {
      const [fixedMin, fixedMax] = getVoxelBounds(voxelPoints, axes.fixedVoxelAxis);
      if (fixedVoxel < fixedMin || fixedVoxel > fixedMax) continue;
      const [low, high] = getVoxelBounds(voxelPoints, axes.horizontalVoxelAxis);
      polygons.push(voxelPoints);
      hMin = Math.min(hMin, low);
      hMax = Math.max(hMax, high);
    }
    if (polygons.length === 0) continue;

    const start = Math.max(0, Math.floor(hMin));
    const end = Math.min(horizontalSize - 1, Math.ceil(hMax));
    for (let horizontalIndex = start; horizontalIndex <= end; horizontalIndex += 1) {
      // Pixel-centre sampling: the rendered mask is read as voxel centres, so boundary edges land
      // on voxel boundaries (+-0.5). The test does not depend on K, so it runs once per (h, v) and
      // is written to every K row the slab owns.
      let inside = false;
      for (const polygon of polygons) {
        if (
          isInsideVoxelPolygon(
            polygon,
            axes.fixedVoxelAxis,
            axes.horizontalVoxelAxis,
            fixedVoxel,
            horizontalIndex
          )
        ) {
          inside = !inside;
        }
      }
      if (inside) {
        for (let k = slab.kStart; k <= slab.kEnd; k += 1) {
          mask[k * horizontalSize + horizontalIndex] = 1;
        }
      }
    }
  }

  return { axes, fixedVoxel, horizontalSize, verticalSize, mask };
}

export function buildMprMaskBoundaryPath(
  volume: Volume,
  contours: ContourSlice[],
  orientation: MprOrientation,
  planePosition: number,
  worldToCanvas: (point: WorldPoint) => [number, number]
): string {
  const section = buildPlaneSection(volume, contours, orientation, planePosition);
  if (!section) return '';
  const { axes, fixedVoxel, horizontalSize, verticalSize, mask } = section;

  const isFilled = (horizontalIndex: number, verticalIndex: number) => {
    if (
      horizontalIndex < 0 ||
      horizontalIndex >= horizontalSize ||
      verticalIndex < 0 ||
      verticalIndex >= verticalSize
    ) {
      return false;
    }
    return mask[verticalIndex * horizontalSize + horizontalIndex] === 1;
  };

  // Voxel boundaries (h ± 0.5, v ± 0.5) get converted back to world coords via
  // voxelToWorld so the SVG path is in world space, then projected through the
  // viewport. Going via voxelToWorld means any direction matrix the volume
  // carries (sign flips, oblique rotation) is honoured automatically.
  const paths: string[] = [];
  for (let verticalIndex = 0; verticalIndex < verticalSize; verticalIndex += 1) {
    for (let horizontalIndex = 0; horizontalIndex < horizontalSize; horizontalIndex += 1) {
      if (!isFilled(horizontalIndex, verticalIndex)) continue;

      const h0 = horizontalIndex - 0.5;
      const h1 = horizontalIndex + 0.5;
      const v0 = verticalIndex - 0.5;
      const v1 = verticalIndex + 0.5;

      if (!isFilled(horizontalIndex, verticalIndex - 1)) {
        paths.push(projectBoundaryEdge(axes, fixedVoxel, h0, v0, h1, v0, volume, worldToCanvas));
      }
      if (!isFilled(horizontalIndex + 1, verticalIndex)) {
        paths.push(projectBoundaryEdge(axes, fixedVoxel, h1, v0, h1, v1, volume, worldToCanvas));
      }
      if (!isFilled(horizontalIndex, verticalIndex + 1)) {
        paths.push(projectBoundaryEdge(axes, fixedVoxel, h1, v1, h0, v1, volume, worldToCanvas));
      }
      if (!isFilled(horizontalIndex - 1, verticalIndex)) {
        paths.push(projectBoundaryEdge(axes, fixedVoxel, h0, v1, h0, v0, volume, worldToCanvas));
      }
    }
  }

  return paths.join(' ');
}
