import type { Vec3 } from './orientationMarkers';

export type ViewDirection = 'A' | 'P' | 'L' | 'R' | 'S' | 'I';

export const VIEW_DIRECTIONS: ReadonlyArray<{ direction: ViewDirection; name: string }> = [
  { direction: 'A', name: 'anterior' },
  { direction: 'P', name: 'posterior' },
  { direction: 'L', name: 'left' },
  { direction: 'R', name: 'right' },
  { direction: 'S', name: 'superior' },
  { direction: 'I', name: 'inferior' },
];

export interface ViewDirectionCamera {
  /** Unit vector from the focal point to the camera, in patient (LPS) coordinates. */
  position: Vec3;
  focalPoint: Vec3;
  viewUp: Vec3;
}

const HEAD_UP: Vec3 = [0, 0, 1];
const POSTERIOR_UP: Vec3 = [0, 1, 0];

// LPS: x grows to the patient's left, y to posterior, z to superior. The camera sits on the named
// side of the patient. The superior and inferior views keep posterior at the top, as the default view does.
const CAMERAS: Record<ViewDirection, { position: Vec3; viewUp: Vec3 }> = {
  A: { position: [0, -1, 0], viewUp: HEAD_UP },
  P: { position: [0, 1, 0], viewUp: HEAD_UP },
  L: { position: [1, 0, 0], viewUp: HEAD_UP },
  R: { position: [-1, 0, 0], viewUp: HEAD_UP },
  S: { position: [0, 0, 1], viewUp: POSTERIOR_UP },
  I: { position: [0, 0, -1], viewUp: POSTERIOR_UP },
};

export function viewDirectionCamera(direction: ViewDirection): ViewDirectionCamera {
  const { position, viewUp } = CAMERAS[direction];
  return { position: [...position], focalPoint: [0, 0, 0], viewUp: [...viewUp] };
}
