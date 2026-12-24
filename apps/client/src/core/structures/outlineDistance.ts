import type { ContourSlice } from '@contourlab/shared-types';

type Edge = [x1: number, y1: number, x2: number, y2: number];

function edgesOf(contours: ContourSlice[]): Edge[] {
  return contours.flatMap(({ points, isClosed }) => {
    const count = points.length / 3;
    // A single point is an edge of no length.
    const edgeCount = isClosed || count === 1 ? count : count - 1;
    return Array.from({ length: edgeCount }, (_, index): Edge => {
      const next = (index + 1) % count;
      return [points[index * 3], points[index * 3 + 1], points[next * 3], points[next * 3 + 1]];
    });
  });
}

function squaredDistanceToEdge(x: number, y: number, [x1, y1, x2, y2]: Edge): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSquared = dx * dx + dy * dy;
  const along = lengthSquared > 0 ? Math.min(1, Math.max(0, ((x - x1) * dx + (y - y1) * dy) / lengthSquared)) : 0;
  return (x - x1 - along * dx) ** 2 + (y - y1 - along * dy) ** 2;
}

/** Squared distance from the point of `from` that is farthest from `edges`, or `floor` if none is farther. */
function farthestSquared(from: ContourSlice[], edges: Edge[], floor: number): number {
  let farthest = floor;
  let nearestEdge = 0;
  for (const { points } of from) {
    for (let index = 0; index < points.length; index += 3) {
      let nearest = Number.POSITIVE_INFINITY;
      // Neighbouring points have neighbouring nearest edges: starting there, a point that cannot
      // raise the result is settled after a few edges instead of all of them.
      const start = nearestEdge;
      for (let step = 0; step < edges.length && nearest > farthest; step += 1) {
        const edge = (start + step) % edges.length;
        const distance = squaredDistanceToEdge(points[index], points[index + 1], edges[edge]);
        if (distance < nearest) {
          nearest = distance;
          nearestEdge = edge;
        }
      }
      if (nearest > farthest) farthest = nearest;
    }
  }
  return farthest;
}

function samePoints(a: ContourSlice[], b: ContourSlice[]): boolean {
  return a.length === b.length && a.every((contour, index) => {
    const other = b[index].points;
    return contour.points.length === other.length && contour.points.every((value, at) => value === other[at]);
  });
}

/**
 * The largest distance in mm from a point of one outline to the nearest edge of the other, taken
 * both ways, over all contours of a slice. It does not depend on where an outline starts, its
 * direction, the order of the contours, or extra points on an edge.
 */
export function outlineDistanceMm(a: ContourSlice[], b: ContourSlice[]): number {
  if (samePoints(a, b)) return 0;
  const oneWay = farthestSquared(a, edgesOf(b), 0);
  return Math.sqrt(farthestSquared(b, edgesOf(a), oneWay));
}
