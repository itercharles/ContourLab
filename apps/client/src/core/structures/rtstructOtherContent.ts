import type { OtherContour, Structure, StructureSet } from '@contourlab/shared-types';

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

const CLOSED_TYPES = new Set(['CLOSED_PLANAR', 'CLOSEDPLANAR_XOR']);

function counts(contours: OtherContour[]): { points: number; lines: number; nonAxial: number; rest: number } {
  const points = contours.filter((contour) => contour.geometricType === 'POINT').length;
  const lines = contours.filter((contour) => contour.geometricType.startsWith('OPEN_')).length;
  // The import keeps a closed contour of three or more points here only when it is not on an axial slice.
  const nonAxial = contours.filter(
    (contour) => CLOSED_TYPES.has(contour.geometricType) && contour.points.length >= 9
  ).length;
  return { points, lines, nonAxial, rest: contours.length - points - lines - nonAxial };
}

/** What a structure holds besides outlines, e.g. "1 point, 2 open lines"; undefined when there is nothing. */
export function describeOtherContours(structure: Structure): string | undefined {
  const { points, lines, nonAxial, rest } = counts(structure.otherContours ?? []);
  const parts = [
    points > 0 ? plural(points, 'point') : '',
    lines > 0 ? plural(lines, 'open line') : '',
    nonAxial > 0 ? plural(nonAxial, 'non-axial outline') : '',
    rest > 0 ? plural(rest, 'other contour') : '',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : undefined;
}

/** The same for the narrow column of the structure list. */
export function shortOtherContours(structure: Structure): string | undefined {
  const contours = structure.otherContours ?? [];
  if (contours.length === 0) return undefined;
  const { points, lines } = counts(contours);
  if (points === contours.length) return plural(points, 'pt');
  if (lines === contours.length) return plural(lines, 'line');
  return `${contours.length} other`;
}

/** The type as the RTSTRUCT has it when the software has no such type, else the structure type. */
export function structureTypeLabel(structure: Structure): string {
  return structure.interpretedType === undefined ? structure.type : structure.interpretedType || 'No type';
}

/** What the user is told after loading a structure set that is not shown in full. */
export function otherContentNotices(structureSet: StructureSet): Array<{ title: string; message: string }> {
  const held = structureSet.structures.flatMap((structure) => {
    const content = describeOtherContours(structure);
    return content ? [`${structure.name} (${content})`] : [];
  });
  const lost = structureSet.structures
    .filter((structure) => structure.unreadableContours)
    .map((structure) => `${structure.name} (${structure.unreadableContours})`);
  return [
    ...(held.length > 0
      ? [{
          title: 'Not everything is shown',
          message: `Points, open lines and outlines that do not lie on an axial slice are not shown in the views or counted in a volume. They are kept, and a push writes them back unchanged: ${held.join(', ')}.`,
        }]
      : []),
    ...(lost.length > 0
      ? [{
          title: 'Contours could not be read',
          message: `Their coordinates are incomplete in the file. They were left out, and a push will not contain them: ${lost.join(', ')}.`,
        }]
      : []),
  ];
}
