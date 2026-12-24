import type { ContourSlice, Structure } from '@contourlab/shared-types';
import { contoursBySlice, sliceRegion } from './VolumeCalculator';

export type ContourQualityIssueType =
  | 'empty'
  | 'open-contour'
  | 'degenerate-contour'
  | 'slice-gap'
  | 'area-jump'
  | 'centroid-jump'
  | 'out-of-bounds';

export type ContourQualitySeverity = 'info' | 'warning';

export interface ContourQualityIssue {
  type: ContourQualityIssueType;
  severity: ContourQualitySeverity;
  message: string;
  slicePosition?: number;
}

export interface ContourQualitySummary {
  issueCount: number;
  warningCount: number;
  issues: ContourQualityIssue[];
}

export interface ContourQualityContext {
  sliceSpacingMm?: number;
  /** z positions of the image slices; without them a gap is judged by sliceSpacingMm. */
  slicePositions?: number[];
  imageBounds?: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  };
  enabledRules?: Partial<Record<ContourQualityIssueType, boolean>>;
}

const MIN_VALID_AREA_MM2 = 0.01;
const AREA_JUMP_RATIO = 3;
const MIN_AREA_JUMP_MM2 = 50;
const MIN_CENTROID_JUMP_MM = 20;

function inferExpectedSpacingMm(contours: ContourSlice[], fallbackSpacingMm: number): number {
  if (Number.isFinite(fallbackSpacingMm) && fallbackSpacingMm > 0) return fallbackSpacingMm;

  const slicePositions = Array.from(new Set(contours.map((contour) => contour.slicePosition)))
    .sort((a, b) => a - b);
  const deltas = slicePositions
    .slice(1)
    .map((position, index) => Math.abs(position - slicePositions[index]))
    .filter((delta) => delta > 0);

  return deltas.length > 0 ? Math.min(...deltas) : 1;
}

/** Index of the image slice nearest to a position. */
function nearestSlice(position: number, positions: number[]): number {
  let nearest = 0;
  for (let index = 1; index < positions.length; index += 1) {
    if (Math.abs(positions[index] - position) < Math.abs(positions[nearest] - position)) nearest = index;
  }
  return nearest;
}

function contourExceedsBounds(
  contour: ContourSlice,
  bounds: NonNullable<ContourQualityContext['imageBounds']>
): boolean {
  for (let index = 0; index < contour.points.length; index += 3) {
    const x = contour.points[index];
    const y = contour.points[index + 1];
    if (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY) {
      return true;
    }
  }

  return false;
}

export function analyzeContourQuality(
  structure: Structure,
  context: number | ContourQualityContext = 1
): ContourQualitySummary {
  const issues: ContourQualityIssue[] = [];
  const normalizedContext =
    typeof context === 'number' ? { sliceSpacingMm: context } : context;
  const sliceSpacingMm = normalizedContext.sliceSpacingMm ?? 1;
  const isRuleEnabled = (rule: ContourQualityIssueType) =>
    normalizedContext.enabledRules?.[rule] !== false;

  if (structure.contours.length === 0) {
    if (isRuleEnabled('empty') && !structure.otherContours?.length) {
      issues.push({
        type: 'empty',
        severity: 'info',
        message: 'No contours in this structure.',
      });
    }
    return {
      issueCount: issues.length,
      warningCount: 0,
      issues,
    };
  }

  const slices = contoursBySlice(structure.contours).map((contours) => ({
    contours,
    slicePosition: contours[0].slicePosition,
    region: sliceRegion(contours),
  }));
  const imagePositions = [...(normalizedContext.slicePositions ?? [])].sort((a, b) => a - b);
  const expectedSpacingMm = inferExpectedSpacingMm(structure.contours, sliceSpacingMm);
  const skipsSlice = (from: number, to: number) =>
    imagePositions.length > 1
      ? nearestSlice(to, imagePositions) - nearestSlice(from, imagePositions) > 1
      : to - from > expectedSpacingMm * 1.5;

  slices.flatMap((slice) => slice.contours).forEach((contour) => {
    const area = sliceRegion([contour]).area_mm2;
    if (isRuleEnabled('open-contour') && !contour.isClosed) {
      issues.push({
        type: 'open-contour',
        severity: 'warning',
        slicePosition: contour.slicePosition,
        message: `Open contour at z=${contour.slicePosition.toFixed(1)} mm.`,
      });
    }
    if (isRuleEnabled('degenerate-contour') && area <= MIN_VALID_AREA_MM2) {
      issues.push({
        type: 'degenerate-contour',
        severity: 'warning',
        slicePosition: contour.slicePosition,
        message: `Degenerate contour at z=${contour.slicePosition.toFixed(1)} mm.`,
      });
    }
    if (
      isRuleEnabled('out-of-bounds') &&
      normalizedContext.imageBounds &&
      contourExceedsBounds(contour, normalizedContext.imageBounds)
    ) {
      issues.push({
        type: 'out-of-bounds',
        severity: 'warning',
        slicePosition: contour.slicePosition,
        message: `Contour extends outside image bounds at z=${contour.slicePosition.toFixed(1)} mm.`,
      });
    }
  });

  for (let index = 1; index < slices.length; index += 1) {
    const previous = slices[index - 1];
    const current = slices[index];
    if (isRuleEnabled('slice-gap') && skipsSlice(previous.slicePosition, current.slicePosition)) {
      issues.push({
        type: 'slice-gap',
        severity: 'warning',
        slicePosition: current.slicePosition,
        message: `Gap from z=${previous.slicePosition.toFixed(1)} to ${current.slicePosition.toFixed(1)} mm.`,
      });
    }

    const previousArea = previous.region.area_mm2;
    const currentArea = current.region.area_mm2;
    const smallerArea = Math.min(previousArea, currentArea);
    const largerArea = Math.max(previousArea, currentArea);
    if (
      isRuleEnabled('area-jump') &&
      smallerArea > MIN_VALID_AREA_MM2 &&
      largerArea - smallerArea >= MIN_AREA_JUMP_MM2 &&
      largerArea / smallerArea >= AREA_JUMP_RATIO
    ) {
      issues.push({
        type: 'area-jump',
        severity: 'warning',
        slicePosition: current.slicePosition,
        message: `Area jump near z=${current.slicePosition.toFixed(1)} mm.`,
      });
    }

    const previousCentroid = previous.region.centroid;
    const currentCentroid = current.region.centroid;
    if (previousCentroid && currentCentroid) {
      const centroidDistance = Math.hypot(
        currentCentroid.x - previousCentroid.x,
        currentCentroid.y - previousCentroid.y
      );
      if (isRuleEnabled('centroid-jump') && centroidDistance >= MIN_CENTROID_JUMP_MM) {
        issues.push({
          type: 'centroid-jump',
          severity: 'warning',
          slicePosition: current.slicePosition,
          message: `Centroid jump near z=${current.slicePosition.toFixed(1)} mm.`,
        });
      }
    }
  }

  return {
    issueCount: issues.length,
    warningCount: issues.filter((issue) => issue.severity === 'warning').length,
    issues,
  };
}
