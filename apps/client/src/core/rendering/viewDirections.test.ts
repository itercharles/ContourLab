import { describe, expect, it } from 'vitest';
import { gizmoMarkers } from './orientationGizmo';
import { VIEW_DIRECTIONS, viewDirectionCamera, type ViewDirection } from './viewDirections';

function markersFor(direction: ViewDirection) {
  const { position, viewUp } = viewDirectionCamera(direction);
  return gizmoMarkers({ viewUp, viewPlaneNormal: position });
}

function marker(direction: ViewDirection, letter: string) {
  const found = markersFor(direction).find((m) => m.letter === letter);
  if (!found) throw new Error(`no ${letter} marker in the ${direction} view`);
  return found;
}

describe('viewDirectionCamera', () => {
  it.each(VIEW_DIRECTIONS.map(({ direction }) => [direction]))(
    'puts the %s direction at the centre facing the viewer @links:SYS-022 @testing:T2',
    (direction) => {
      expect(marker(direction, direction)).toEqual({ letter: direction, x: 0, y: 0, facing: true });
    }
  );

  it.each([['A'], ['P'], ['L'], ['R']] as const)(
    'has superior at the top in the %s view @links:SRS-046 @testing:T1',
    (direction) => {
      const s = marker(direction, 'S');
      expect(s.x).toBeCloseTo(0);
      expect(s.y).toBeCloseTo(1);
    }
  );

  it.each([['S'], ['I']] as const)(
    'has posterior at the top in the %s view @links:SRS-046 @testing:T1',
    (direction) => {
      const p = marker(direction, 'P');
      expect(p.x).toBeCloseTo(0);
      expect(p.y).toBeCloseTo(1);
    }
  );

  it('shows the patient\'s left at the right of the screen from the front and at the left from behind @links:SRS-046 @testing:T1', () => {
    expect(marker('A', 'L').x).toBeCloseTo(1);
    expect(marker('P', 'L').x).toBeCloseTo(-1);
  });

  it('gives a new camera each time and keeps the focal point at the origin', () => {
    const first = viewDirectionCamera('A');
    first.position[0] = 5;
    expect(viewDirectionCamera('A').position).toEqual([0, -1, 0]);
    expect(first.focalPoint).toEqual([0, 0, 0]);
  });
});
