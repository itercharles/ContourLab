import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { WorldPoint } from '../../core/contouring/contourOverlayUtils';
import type { SliceOperation } from '../../core/contouring/sliceEdit';

interface ViewportLike {
  canvasToWorld: (point: [number, number]) => ArrayLike<number>;
  worldToCanvas: (point: [number, number, number]) => ArrayLike<number>;
}

interface Args {
  /** Brush or Eraser active on a view where the user may draw. */
  enabled: boolean;
  tool: string;
  brushSizeMm: number;
  viewport: ViewportLike | null | undefined;
  canvasOffset: [number, number];
  /** Canvas point to world point on the plane the view shows. */
  toWorld: (canvasPoint: [number, number]) => WorldPoint | null;
  /** Add or remove for a Brush stroke starting here, on what the view shows (Shift and Eraser excluded). */
  decide: (centre: WorldPoint, radiusMm: number) => SliceOperation;
  /** Apply a finished stroke. */
  commit: (path: WorldPoint[], radiusMm: number, operation: SliceOperation) => void;
}

interface Stroke {
  path: WorldPoint[];
  operation: SliceOperation;
  lastCanvas: [number, number];
}

/** Millimetres per canvas pixel at a point, from two canvasToWorld points. */
export function mmPerCanvasPixel(viewport: ViewportLike, at: [number, number]): number {
  const a = viewport.canvasToWorld(at);
  const b = viewport.canvasToWorld([at[0] + 10, at[1]]);
  const mm = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 10;
  return mm > 0 && Number.isFinite(mm) ? mm : 1;
}

/** Drop points closer than `minDistance` to the last kept one; the first and last always stay. */
export function thinPath(path: WorldPoint[], minDistance: number): WorldPoint[] {
  if (path.length <= 2) return path;
  const kept: WorldPoint[] = [path[0]];
  for (let index = 1; index < path.length - 1; index += 1) {
    const last = kept[kept.length - 1];
    const point = path[index];
    if (Math.hypot(point[0] - last[0], point[1] - last[1], point[2] - last[2]) >= minDistance) kept.push(point);
  }
  kept.push(path[path.length - 1]);
  return kept;
}

/**
 * A Brush or Eraser stroke: the circle of the brush size follows the pointer, a drag collects a path
 * and shows the band it sweeps (in the structure's colour when it adds, as an erase outline when it
 * removes), and release applies it once. Add or remove is fixed when the stroke starts.
 */
export function useBrushStroke(args: Args) {
  const { enabled, tool, brushSizeMm, viewport: maybeViewport, canvasOffset, toWorld, decide, commit } = args;
  const [hover, setHover] = useState<[number, number] | null>(null);
  const [stroke, setStroke] = useState<Stroke | null>(null);
  const strokeRef = useRef<Stroke | null>(null);
  const viewport = maybeViewport ?? null;
  const radiusMm = brushSizeMm / 2;

  const radiusPx = (at: [number, number]) => (viewport ? radiusMm / mmPerCanvasPixel(viewport, at) : radiusMm);

  const update = (next: Stroke | null) => {
    strokeRef.current = next;
    setStroke(next);
  };

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>, canvasPoint: [number, number]): boolean => {
    if (!enabled) return false;
    const world = toWorld(canvasPoint);
    if (!world) return true;
    const operation: SliceOperation =
      tool === 'eraser' || event.shiftKey ? 'subtract' : decide(world, radiusMm);
    update({ path: [world], operation, lastCanvas: canvasPoint });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    return true;
  };

  const onPointerMove = (canvasPoint: [number, number]) => {
    setHover(canvasPoint);
    const current = strokeRef.current;
    if (!current) return;
    const dx = canvasPoint[0] - current.lastCanvas[0];
    const dy = canvasPoint[1] - current.lastCanvas[1];
    if (dx * dx + dy * dy < 0.25) return;
    const world = toWorld(canvasPoint);
    if (!world) return;
    update({ ...current, path: [...current.path, world], lastCanvas: canvasPoint });
  };

  const onPointerUp = (): boolean => {
    const current = strokeRef.current;
    if (!current) return false;
    update(null);
    commit(thinPath(current.path, radiusMm / 4), radiusMm, current.operation);
    return true;
  };

  const cancel = (): boolean => {
    const had = strokeRef.current !== null;
    update(null);
    return had;
  };

  const project = (world: WorldPoint): [number, number] | null => {
    if (!viewport) return null;
    try {
      const canvas = viewport.worldToCanvas(world);
      return [canvas[0] + canvasOffset[0], canvas[1] + canvasOffset[1]];
    } catch {
      return null;
    }
  };

  let preview: { d: string; width: number; operation: SliceOperation } | null = null;
  if (enabled && stroke && viewport) {
    const points = stroke.path.map(project).filter((point): point is [number, number] => point !== null);
    if (points.length > 0) {
      const [first, ...rest] = points;
      const d = `M ${first[0]} ${first[1]} ${(rest.length ? rest : [first]).map((p) => `L ${p[0]} ${p[1]}`).join(' ')}`;
      preview = { d, width: 2 * radiusPx(stroke.lastCanvas), operation: stroke.operation };
    }
  }

  const circle =
    enabled && hover
      ? { cx: hover[0] + canvasOffset[0], cy: hover[1] + canvasOffset[1], r: radiusPx(hover) }
      : null;

  return {
    stroking: stroke !== null,
    preview,
    circle,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    cancel,
    clearHover: () => setHover(null),
  };
}
