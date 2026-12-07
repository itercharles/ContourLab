import { describe, expect, it } from 'vitest';
import { gizmoMarkers, type GizmoMarker } from './orientationGizmo';

function marker(markers: GizmoMarker[], letter: string): GizmoMarker | undefined {
  return markers.find((m) => m.letter === letter);
}

describe('gizmoMarkers', () => {
  it('@links:SRS-045 @testing:T1 puts L at the right, P at the top and S at the centre for the default 3D camera', () => {
    const markers = gizmoMarkers({ viewUp: [0, 1, 0], viewPlaneNormal: [0, 0, 1] });

    expect(marker(markers, 'L')).toMatchObject({ x: 1, y: 0, facing: true });
    expect(marker(markers, 'R')).toMatchObject({ x: -1, y: 0 });
    expect(marker(markers, 'P')).toMatchObject({ x: 0, y: 1 });
    expect(marker(markers, 'A')).toMatchObject({ x: 0, y: -1 });
    expect(marker(markers, 'S')).toEqual({ letter: 'S', x: 0, y: 0, facing: true });
    expect(marker(markers, 'I')).toBeUndefined();
  });

  it('@links:SRS-045 @testing:T2 moves the markers when the camera is turned and flags the far side', () => {
    // Looking from the patient's left toward the right with posterior up: superior is on the left.
    const turned = gizmoMarkers({ viewUp: [0, 1, 0], viewPlaneNormal: [1, 0, 0] });
    expect(marker(turned, 'S')).toMatchObject({ x: -1, y: 0 });
    expect(marker(turned, 'I')).toMatchObject({ x: 1, y: 0 });
    expect(marker(turned, 'L')).toEqual({ letter: 'L', x: 0, y: 0, facing: true });

    // A turn of 45 degrees: the marker for the end that points away is flagged.
    const half = Math.SQRT1_2;
    const oblique = gizmoMarkers({ viewUp: [0, 1, 0], viewPlaneNormal: [half, 0, half] });
    expect(marker(oblique, 'L')?.facing).toBe(true);
    expect(marker(oblique, 'R')?.facing).toBe(false);
    expect(marker(oblique, 'S')?.facing).toBe(true);
    expect(marker(oblique, 'I')?.facing).toBe(false);
  });

  it('@links:SRS-045 @testing:T2 uses the true screen axes when viewUp is not perpendicular to the plane normal', () => {
    // Camera raised 30 degrees: the plane normal tilts toward posterior, viewUp stays +y.
    const markers = gizmoMarkers({ viewUp: [0, 1, 0], viewPlaneNormal: [0, 0.5, Math.sqrt(3) / 2] });

    expect(marker(markers, 'P')?.x).toBeCloseTo(0);
    expect(marker(markers, 'P')?.y).toBeCloseTo(Math.sqrt(3) / 2);
    expect(marker(markers, 'S')?.y).toBeCloseTo(-0.5);
    expect(marker(markers, 'S')?.facing).toBe(true);
    expect(marker(markers, 'I')?.facing).toBe(false);
  });

  it('@links:SRS-045 @testing:T3 keeps only the end that faces the viewer for an axis seen end-on', () => {
    const fromBelow = gizmoMarkers({ viewUp: [0, 1, 0], viewPlaneNormal: [0, 0, -1] });
    expect(marker(fromBelow, 'I')).toEqual({ letter: 'I', x: 0, y: 0, facing: true });
    expect(marker(fromBelow, 'S')).toBeUndefined();

    const fromBehind = gizmoMarkers({ viewUp: [0, 0, 1], viewPlaneNormal: [0, 1, 0] });
    expect(marker(fromBehind, 'P')).toEqual({ letter: 'P', x: 0, y: 0, facing: true });
    expect(marker(fromBehind, 'A')).toBeUndefined();
    expect(fromBehind).toHaveLength(5);
  });

  it('@links:SRS-045 @testing:T3 returns no marker for a degenerate camera', () => {
    expect(gizmoMarkers({ viewUp: [0, 0, 0], viewPlaneNormal: [0, 0, 1] })).toEqual([]);
    expect(gizmoMarkers({ viewUp: [0, 1, 0], viewPlaneNormal: [0, 0, 0] })).toEqual([]);
    expect(gizmoMarkers({ viewUp: [0, 0, 1], viewPlaneNormal: [0, 0, 1] })).toEqual([]);
  });
});
