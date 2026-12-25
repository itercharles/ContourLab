import type { ContourSlice, Volume } from '@contourlab/shared-types';
import { voxelToWorld, worldToContinuousVoxel } from '../rendering/threeDGeometry';
import {
  buildPlaneSection,
  computeSliceSlabs,
  getVoxelAxes,
  planeVoxel,
  type MprOrientation,
  type Vec3,
} from './contourMaskReslice';
import type { WorldPoint } from './contourOverlayUtils';
import type { InterpolationFrame } from './InterpolationEngine';
import {
  rasterizeContoursToMask,
  sliceTolerance,
  traceMaskLoops,
} from './sliceMask';
import { isWithinPath } from './sliceEdit';
import { redrawSlice } from './slicePieces';

// Edits made in the sagittal and coronal views. Contours stay stored per axial slice, so an edit is
// a region that is added to, or removed from, the structure's mask on each axial slice it reaches.
// The starting mask of a slice is what the view shows for it (the slab that owns that row), so an
// edit changes what the user sees; only the slices the edit changes are traced again and written.

export type PlaneOperation = 'add' | 'subtract';

export type PlaneRegion =
  | { kind: 'sphere'; center: WorldPoint; radiusMm: number }
  // The volume a sphere sweeps along a drag path (a brush or eraser stroke).
  | { kind: 'sweep'; path: WorldPoint[]; radiusMm: number }
  // The area inside a closed outline drawn on the plane, one voxel thick.
  | { kind: 'outline'; points: WorldPoint[] }
  // The area between an outline as shown and as edited, one voxel thick. For a hole the enclosed
  // area lies outside the structure, so the roles of the two outlines swap.
  | { kind: 'change'; before: WorldPoint[]; after: WorldPoint[]; isHole: boolean };

export interface PlaneEditResult {
  contours: ContourSlice[];
  // Image slices the region reaches, and those among them whose mask it changed.
  reachedSlices: number;
  changedSlices: number;
}

type Range = [number, number];
interface Box {
  i: Range;
  j: Range;
  k: Range;
}
type CellOp = (i: number, j: number, k: number) => 0 | 1 | -1;

function isInsidePolygon(polygon: Array<[number, number]>, x: number, y: number): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const [xi, yi] = polygon[index];
    const [xj, yj] = polygon[previous];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || Number.EPSILON) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function boundsOf(polygon: Array<[number, number]>): { h: Range; v: Range } {
  let hMin = Infinity;
  let hMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;
  for (const [h, v] of polygon) {
    hMin = Math.min(hMin, h);
    hMax = Math.max(hMax, h);
    vMin = Math.min(vMin, v);
    vMax = Math.max(vMax, v);
  }
  return { h: [hMin, hMax], v: [vMin, vMax] };
}

function clampRange(range: Range, size: number): Range {
  return [Math.max(0, Math.ceil(range[0])), Math.min(size - 1, Math.floor(range[1]))];
}

// An outline's points on the plane's (horizontal, vertical) voxel grid.
function toPlanePolygon(points: WorldPoint[], volume: Volume, orientation: MprOrientation): Array<[number, number]> {
  const axes = getVoxelAxes(orientation);
  return points.map((point) => {
    const voxel = worldToContinuousVoxel(point, volume);
    return [voxel[axes.horizontalVoxelAxis], voxel[2]];
  });
}

function applyCells(
  contours: ContourSlice[],
  frames: InterpolationFrame[],
  volume: Volume,
  box: Box,
  op: CellOp
): PlaneEditResult {
  const width = volume.dimensions[0];
  const height = volume.dimensions[1];
  const depth = volume.dimensions[2];
  const iRange = clampRange(box.i, width);
  const jRange = clampRange(box.j, height);
  const kRange = clampRange(box.k, depth);
  const tolerance = sliceTolerance(volume);
  const slabs = computeSliceSlabs(contours, volume);

  const replacedPositions: number[] = [];
  const written: ContourSlice[] = [];
  let reachedSlices = 0;
  let changedSlices = 0;
  const seenRows = new Set<number>();

  for (const frame of frames) {
    const row = Math.round(worldToContinuousVoxel([volume.origin[0], volume.origin[1], frame.sliceLocation], volume)[2]);
    if (row < kRange[0] || row > kRange[1] || seenRows.has(row)) continue;
    seenRows.add(row);

    const owner = slabs.find((slab) => row >= slab.kStart && row <= slab.kEnd);
    const drawn = owner ? owner.members.map((member) => member.contour) : [];
    const start = rasterizeContoursToMask(drawn, volume);
    const next = new Uint8Array(start);

    const cleared = new Uint8Array(start.length);
    let reached = false;
    for (let j = jRange[0]; j <= jRange[1]; j += 1) {
      for (let i = iRange[0]; i <= iRange[1]; i += 1) {
        const change = op(i, j, row);
        if (change === 0) continue;
        reached = true;
        next[j * width + i] = change === 1 ? 1 : 0;
        if (change === -1) cleared[j * width + i] = 1;
      }
    }
    if (!reached) continue;
    reachedSlices += 1;

    const redrawn = redrawSlice(
      drawn,
      volume,
      start,
      next,
      (pixel) => cleared[pixel] === 1,
      frame.sliceLocation,
      frame.sopInstanceUID
    );
    if (!redrawn) continue;
    changedSlices += 1;
    replacedPositions.push(frame.sliceLocation);
    written.push(...redrawn);
  }

  if (changedSlices === 0) return { contours, reachedSlices, changedSlices };

  const kept = contours.filter(
    (contour) => !replacedPositions.some((position) => Math.abs(contour.slicePosition - position) <= tolerance)
  );
  return {
    contours: [...kept, ...written].sort((a, b) => a.slicePosition - b.slicePosition),
    reachedSlices,
    changedSlices,
  };
}

export function applyPlaneEdit(
  contours: ContourSlice[],
  frames: InterpolationFrame[],
  volume: Volume,
  orientation: MprOrientation,
  planePosition: number,
  region: PlaneRegion,
  operation: PlaneOperation
): PlaneEditResult {
  const unchanged: PlaneEditResult = { contours, reachedSlices: 0, changedSlices: 0 };
  const axes = getVoxelAxes(orientation);
  const [width, height, depth] = volume.dimensions;

  if (region.kind === 'sphere') {
    const centre = worldToContinuousVoxel(region.center, volume);
    const reach = [0, 1, 2].map((axis) => region.radiusMm / Math.abs(volume.spacing[axis]));
    const radiusSquared = region.radiusMm * region.radiusMm;
    const change = operation === 'add' ? 1 : -1;
    return applyCells(
      contours,
      frames,
      volume,
      {
        i: [centre[0] - reach[0], centre[0] + reach[0]],
        j: [centre[1] - reach[1], centre[1] + reach[1]],
        k: [centre[2] - reach[2], centre[2] + reach[2]],
      },
      (i, j, k) => {
        const world = voxelToWorld([i, j, k], volume);
        const dx = world[0] - region.center[0];
        const dy = world[1] - region.center[1];
        const dz = world[2] - region.center[2];
        return dx * dx + dy * dy + dz * dz <= radiusSquared ? change : 0;
      }
    );
  }

  if (region.kind === 'sweep') {
    if (region.path.length === 0 || region.radiusMm <= 0) return unchanged;
    const voxels = region.path.map((point) => worldToContinuousVoxel(point, volume));
    const reach = [0, 1, 2].map((axis) => region.radiusMm / Math.abs(volume.spacing[axis]));
    const range = (axis: number): Range => [
      Math.min(...voxels.map((voxel) => voxel[axis])) - reach[axis],
      Math.max(...voxels.map((voxel) => voxel[axis])) + reach[axis],
    ];
    const path = region.path.map((point) => [point[0], point[1], point[2]]);
    const change = operation === 'add' ? 1 : -1;
    return applyCells(contours, frames, volume, { i: range(0), j: range(1), k: range(2) }, (i, j, k) =>
      isWithinPath(voxelToWorld([i, j, k], volume), path, region.radiusMm) ? change : 0
    );
  }

  const layer = Math.round(planeVoxel(volume, orientation, planePosition));
  const layerSize = axes.fixedVoxelAxis === 0 ? width : height;
  if (layer < 0 || layer >= layerSize || depth <= 0) return unchanged;

  const horizontalIsJ = axes.fixedVoxelAxis === 0;
  const polygons =
    region.kind === 'outline'
      ? [toPlanePolygon(region.points, volume, orientation)]
      : [toPlanePolygon(region.before, volume, orientation), toPlanePolygon(region.after, volume, orientation)];
  if (polygons.some((polygon) => polygon.length < 3)) return unchanged;

  const all = polygons.map(boundsOf);
  const h: Range = [Math.min(...all.map((b) => b.h[0])), Math.max(...all.map((b) => b.h[1]))];
  const v: Range = [Math.min(...all.map((b) => b.v[0])), Math.max(...all.map((b) => b.v[1]))];

  const decide = (horizontal: number, vertical: number): 0 | 1 | -1 => {
    if (region.kind === 'outline') {
      return isInsidePolygon(polygons[0], horizontal, vertical) ? (operation === 'add' ? 1 : -1) : 0;
    }
    const inBefore = isInsidePolygon(polygons[0], horizontal, vertical);
    const inAfter = isInsidePolygon(polygons[1], horizontal, vertical);
    if (inBefore === inAfter) return 0;
    const gained = inAfter;
    return gained === !region.isHole ? 1 : -1;
  };

  return applyCells(
    contours,
    frames,
    volume,
    horizontalIsJ ? { i: [layer, layer], j: h, k: v } : { i: h, j: [layer, layer], k: v },
    (i, j, k) => {
      if ((horizontalIsJ ? i : j) !== layer) return 0;
      return decide(horizontalIsJ ? j : i, k);
    }
  );
}

export interface SectionOutline {
  points: WorldPoint[];
  isHole: boolean;
}

function perpendicularDistance(point: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.hypot(dx, dy);
  if (length === 0) return Math.hypot(point[0] - a[0], point[1] - a[1]);
  return Math.abs(dy * (point[0] - a[0]) - dx * (point[1] - a[1])) / length;
}

function simplifyOpen(points: Array<[number, number]>, tolerance: number): Array<[number, number]> {
  if (points.length <= 2) return points;
  let farthest = -1;
  let farthestDistance = tolerance;
  for (let index = 1; index < points.length - 1; index += 1) {
    const distance = perpendicularDistance(points[index], points[0], points[points.length - 1]);
    if (distance > farthestDistance) {
      farthest = index;
      farthestDistance = distance;
    }
  }
  if (farthest === -1) return [points[0], points[points.length - 1]];
  const left = simplifyOpen(points.slice(0, farthest + 1), tolerance);
  const right = simplifyOpen(points.slice(farthest), tolerance);
  return [...left.slice(0, -1), ...right];
}

// Douglas-Peucker on a closed loop, split at the corner farthest from the first so neither half
// is degenerate.
function simplifyLoop(loop: Array<[number, number]>, tolerance: number): Array<[number, number]> {
  let split = 0;
  let farthest = -1;
  loop.forEach((point, index) => {
    const distance = Math.hypot(point[0] - loop[0][0], point[1] - loop[0][1]);
    if (distance > farthest) {
      farthest = distance;
      split = index;
    }
  });
  const first = simplifyOpen(loop.slice(0, split + 1), tolerance);
  const second = simplifyOpen([...loop.slice(split), loop[0]], tolerance);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

// Each outline the view shows of the structure on this plane, outer boundaries and holes, as the
// vertices of an outline that stays within half a voxel of the section.
export function traceSectionOutlines(
  volume: Volume,
  contours: ContourSlice[],
  orientation: MprOrientation,
  planePosition: number
): SectionOutline[] {
  const section = buildPlaneSection(volume, contours, orientation, planePosition);
  if (!section) return [];
  const { axes, fixedVoxel, horizontalSize, verticalSize, mask } = section;

  return traceMaskLoops(mask, horizontalSize, verticalSize).flatMap((loop) => {
    let area = 0;
    loop.forEach(([x, y], index) => {
      const [nextX, nextY] = loop[(index + 1) % loop.length];
      area += x * nextY - nextX * y;
    });
    const corners = loop.map(([x, y]): [number, number] => [x - 0.5, y - 0.5]);
    const simplified = simplifyLoop(corners, 0.5);
    if (simplified.length < 3) return [];
    const points = simplified.map(([horizontal, vertical]) => {
      const voxel: Vec3 = [0, 0, 0];
      voxel[axes.fixedVoxelAxis] = fixedVoxel;
      voxel[axes.horizontalVoxelAxis] = horizontal;
      voxel[axes.verticalVoxelAxis] = vertical;
      return voxelToWorld(voxel, volume) as WorldPoint;
    });
    return [{ points, isHole: area < 0 }];
  });
}

function segmentsCross(a: [number, number], b: [number, number], c: [number, number], d: [number, number]): boolean {
  const orient = (p: [number, number], q: [number, number], r: [number, number]) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = orient(c, d, a);
  const d2 = orient(c, d, b);
  const d3 = orient(a, b, c);
  const d4 = orient(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

// False when an edited outline crosses itself or one of the other outlines on the plane, which
// would make its inside undefined. Outlines that merely share an end point are not crossing.
export function outlineIsValid(
  volume: Volume,
  orientation: MprOrientation,
  edited: WorldPoint[],
  others: WorldPoint[][]
): boolean {
  const own = toPlanePolygon(edited, volume, orientation);
  const edges = (polygon: Array<[number, number]>) =>
    polygon.map((point, index) => [point, polygon[(index + 1) % polygon.length]] as const);
  const ownEdges = edges(own);

  for (let a = 0; a < ownEdges.length; a += 1) {
    for (let b = a + 2; b < ownEdges.length; b += 1) {
      if (a === 0 && b === ownEdges.length - 1) continue;
      if (segmentsCross(ownEdges[a][0], ownEdges[a][1], ownEdges[b][0], ownEdges[b][1])) return false;
    }
  }
  for (const other of others) {
    for (const [c, d] of edges(toPlanePolygon(other, volume, orientation))) {
      if (ownEdges.some(([a, b]) => segmentsCross(a, b, c, d))) return false;
    }
  }
  return true;
}
