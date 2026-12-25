// Cornerstone puts the slices of a series on evenly spaced planes, the average distance apart, whatever
// their positions. On a series whose spacing changes (2.5 mm in one region, 5 mm in another) an image is
// so shown up to centimetres from its place, and a contour drawn on it goes to another slice. This gives
// a grid fine enough that every slice has a plane at its own position; the planes between slices show
// the nearest slice again.

/** A slice this close to its plane is at its place. */
export const PLANE_TOLERANCE_MM = 0.1;
const MAX_PLANES = 800;
// Two slices equally near: the lower position is taken, wherever this is asked, also after rounding.
const TIE_MM = 0.01;

export interface SliceGrid {
  /** Position of each plane, ascending and evenly spaced. */
  planes: number[];
  /** For each plane, the index of the slice it shows. */
  sliceOfPlane: number[];
  /** The farthest a slice lies from its plane. */
  largestShift_mm: number;
}

/** Index of the slice nearest to a position; of two equally near ones the lower. */
export function nearestSliceIndex(positions: number[], position: number): number {
  let nearest = -1;
  let smallest = Infinity;
  positions.forEach((candidate, index) => {
    const distance = Math.abs(candidate - position);
    const tied = Math.abs(distance - smallest) <= TIE_MM;
    if (tied ? candidate < positions[nearest] : distance < smallest) {
      nearest = index;
      smallest = distance;
    }
  });
  return nearest;
}

/**
 * The coarsest even grid on which each slice has a plane of its own within PLANE_TOLERANCE_MM, or else
 * the closest fit with a bounded number of planes; null when two slices lie too close for any of them.
 */
export function layOutSlices(positions: number[]): SliceGrid | null {
  const count = positions.length;
  if (count === 0) return null;
  const order = positions.map((_, index) => index).sort((a, b) => positions[a] - positions[b]);
  const first = positions[order[0]];
  const range = positions[order[count - 1]] - first;
  if (count === 1) return { planes: [first], sliceOfPlane: [0], largestShift_mm: 0 };

  let best: { steps: number; shift: number } | null = null;
  for (let steps = count - 1; steps < Math.max(MAX_PLANES, count); steps += 1) {
    const step = range / steps;
    let shift = 0;
    let previous = -1;
    const separate = order.every((index) => {
      const plane = Math.round((positions[index] - first) / step);
      const ok = plane > previous;
      previous = plane;
      shift = Math.max(shift, Math.abs(positions[index] - first - plane * step));
      return ok;
    });
    if (!separate) continue;
    if (!best || shift < best.shift) best = { steps, shift };
    if (shift <= PLANE_TOLERANCE_MM) break;
  }
  if (!best) return null;

  const step = range / best.steps;
  const planes = Array.from({ length: best.steps + 1 }, (_, plane) => first + plane * step);
  const sliceOfPlane = planes.map((position) => nearestSliceIndex(positions, position));
  // A slice's own plane shows that slice, also when it lies a little nearer to another one.
  for (const index of order) sliceOfPlane[Math.round((positions[index] - first) / step)] = index;
  return { planes, sliceOfPlane, largestShift_mm: best.shift };
}
