import type { Structure, StructureExtent } from '@contourlab/shared-types';

/**
 * How far the contours of a structure reach: the highest and lowest contour slice position and the
 * x and y spread of every usable polygon (three points or more), in mm. This is the extent of the
 * contours themselves, not of the slabs the volume counts for them. Undefined without a usable polygon.
 */
export function computeStructureExtent(structure: Pick<Structure, 'contours'>): StructureExtent | undefined {
  let superior = -Infinity;
  let inferior = Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let usable = false;

  for (const contour of structure.contours) {
    if (contour.points.length < 9) continue;
    usable = true;
    superior = Math.max(superior, contour.slicePosition);
    inferior = Math.min(inferior, contour.slicePosition);
    for (let i = 0; i < contour.points.length; i += 3) {
      minX = Math.min(minX, contour.points[i]);
      maxX = Math.max(maxX, contour.points[i]);
      minY = Math.min(minY, contour.points[i + 1]);
      maxY = Math.max(maxY, contour.points[i + 1]);
    }
  }

  if (!usable) return undefined;
  return {
    superior_mm: superior,
    inferior_mm: inferior,
    span_mm: superior - inferior,
    width_x_mm: maxX - minX,
    width_y_mm: maxY - minY,
  };
}
