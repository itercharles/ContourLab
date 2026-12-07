import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ViewportCamera } from '../../core/rendering/orientationMarkers';
import ThreeDOrientationMarkers from './ThreeDOrientationMarkers';

function makeScene(initial: ViewportCamera | null) {
  let camera = initial;
  const listeners = new Set<() => void>();
  const unsubscribe = vi.fn();
  return {
    scene: {
      getCamera: () => camera,
      onCameraChange: (listener: () => void) => {
        listeners.add(listener);
        return () => {
          unsubscribe();
          listeners.delete(listener);
        };
      },
    },
    setCamera(next: ViewportCamera | null) {
      camera = next;
      listeners.forEach((listener) => listener());
    },
    listeners,
    unsubscribe,
  };
}

const DEFAULT_CAMERA: ViewportCamera = { viewUp: [0, 1, 0], viewPlaneNormal: [0, 0, 1] };
const FROM_THE_LEFT: ViewportCamera = { viewUp: [0, 1, 0], viewPlaneNormal: [1, 0, 0] };

function letters(): string[] {
  return Array.from(document.querySelectorAll('[data-orientation]')).map((el) => el.getAttribute('data-orientation') ?? '');
}

function position(letter: string): { x: string | null; y: string | null } {
  const el = document.querySelector(`[data-orientation="${letter}"]`);
  return { x: el?.getAttribute('x') ?? null, y: el?.getAttribute('y') ?? null };
}

describe('ThreeDOrientationMarkers', () => {
  it('@links:SYS-014 @testing:T4 draws the letters from the scene camera and moves them when the camera changes', () => {
    const { scene, setCamera } = makeScene(DEFAULT_CAMERA);
    render(<ThreeDOrientationMarkers scene={scene} />);

    expect(screen.getByRole('group', { name: 'Patient orientation (3D)' })).toBeTruthy();
    expect(letters().sort()).toEqual(['A', 'L', 'P', 'R', 'S']);
    expect(Number(position('L').x)).toBeGreaterThan(0);
    expect(Number(position('P').y)).toBeLessThan(0);
    expect(Number(position('S').x)).toBe(0);

    act(() => setCamera(FROM_THE_LEFT));

    expect(letters().sort()).toEqual(['A', 'I', 'L', 'P', 'S']);
    expect(Number(position('S').x)).toBeLessThan(0);
    expect(Number(position('I').x)).toBeGreaterThan(0);
    expect(Number(position('L').x)).toBe(0);
  });

  it('@links:SRS-045 @testing:T4 dims the markers that point away from the viewer', () => {
    const half = Math.SQRT1_2;
    const { scene } = makeScene({ viewUp: [0, 1, 0], viewPlaneNormal: [half, 0, half] });
    render(<ThreeDOrientationMarkers scene={scene} />);

    expect(document.querySelector('[data-orientation="L"]')?.getAttribute('data-facing')).toBe('true');
    expect(document.querySelector('[data-orientation="R"]')?.getAttribute('data-facing')).toBe('false');
    expect(document.querySelector('[data-orientation="R"]')?.getAttribute('class')).toContain('opacity-40');
    expect(document.querySelector('[data-orientation="L"]')?.getAttribute('class')).not.toContain('opacity-40');
  });

  it('@links:SRS-045 @testing:T4 draws nothing without a scene or when the camera is unreadable', () => {
    const { rerender } = render(<ThreeDOrientationMarkers scene={null} />);
    expect(screen.queryByRole('group')).toBeNull();

    const readable = makeScene(DEFAULT_CAMERA);
    rerender(<ThreeDOrientationMarkers scene={readable.scene} />);
    expect(letters().length).toBeGreaterThan(0);

    act(() => readable.setCamera(null));
    expect(screen.queryByRole('group')).toBeNull();

    const unreadable = makeScene(null);
    rerender(<ThreeDOrientationMarkers scene={unreadable.scene} />);
    expect(screen.queryByRole('group')).toBeNull();

    rerender(<ThreeDOrientationMarkers scene={null} />);
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('@links:SRS-045 @testing:T4 releases its camera subscription when unmounted', () => {
    const { scene, listeners, unsubscribe } = makeScene(DEFAULT_CAMERA);
    const { unmount } = render(<ThreeDOrientationMarkers scene={scene} />);
    expect(listeners.size).toBe(1);

    unmount();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(0);
  });
});
