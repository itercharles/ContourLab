import { useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { Structure, Volume } from '@contourlab/shared-types';
import { ContourEngine } from '../../core/contouring/ContourEngine';
import {
  flattenWorldPoints,
  projectContourToCanvasPath,
  type WorldPoint,
} from '../../core/contouring/contourOverlayUtils';
import type { InterpolationFrame } from '../../core/contouring/InterpolationEngine';
import {
  applyPlaneEdit,
  outlineIsValid,
  traceSectionOutlines,
  type PlaneOperation,
  type PlaneRegion,
} from '../../core/contouring/planeEdit';
import { StructureSetManager } from '../../core/structures/StructureSetManager';
import { buildPlaneSection } from '../../core/contouring/contourMaskReslice';
import { strokeOperation } from '../../core/contouring/sliceEdit';
import { worldToContinuousVoxel } from '../../core/rendering/threeDGeometry';
import { useBrushStroke } from './useBrushStroke';

// Contour tools in the sagittal and coronal views. Pointer input becomes a region on the plane the
// view shows (core/contouring/planeEdit.ts applies it to the axial contours); this hook only turns
// pointer input into regions and reports what happened.

type PlaneOrientation = 'SAGITTAL' | 'CORONAL';

interface PlaneViewport {
  canvasToWorld: (canvasPoint: [number, number]) => [number, number, number];
  worldToCanvas: (worldPoint: [number, number, number]) => [number, number];
}

interface Args {
  orientation: 'AXIAL' | 'SAGITTAL' | 'CORONAL';
  // A contour tool is selected and may be used (not the QA stage).
  toolActive: boolean;
  tool: string;
  brushSizeMm: number;
  viewport: PlaneViewport | undefined;
  canvasOffset: [number, number];
  volume: Volume | undefined;
  frames: InterpolationFrame[];
  planePosition: number;
  structureSetId: string | undefined;
  structure: Structure | undefined;
  getCanvasPoint: (event: ReactPointerEvent<SVGSVGElement>) => [number, number] | null;
  setStatus: (message: string | null) => void;
}

interface Handle {
  key: string;
  canvas: [number, number];
}

interface DragState {
  loopIndex: number;
  vertex: number;
  points: WorldPoint[];
}

const VERTEX_RADIUS_PX = 8;
const EDGE_RADIUS_PX = 12;

function distanceToSegment(point: [number, number], start: [number, number], end: [number, number]): number {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(point[0] - start[0], point[1] - start[1]);
  const t = Math.max(0, Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / lengthSquared));
  return Math.hypot(point[0] - (start[0] + t * dx), point[1] - (start[1] + t * dy));
}

export function usePlaneEdit(args: Args) {
  const {
    orientation, toolActive, tool, brushSizeMm, viewport, canvasOffset, volume, frames,
    planePosition, structureSetId, structure, getCanvasPoint, setStatus,
  } = args;
  const active = toolActive && orientation !== 'AXIAL';
  const planeOrientation = orientation === 'SAGITTAL' ? 'SAGITTAL' : 'CORONAL' satisfies PlaneOrientation;
  const planeAxis = orientation === 'SAGITTAL' ? 0 : 1;
  const planeName = orientation === 'SAGITTAL' ? 'sagittal' : 'coronal';

  const [draftPoints, setDraftPoints] = useState<WorldPoint[]>([]);
  const [drag, setDrag] = useState<DragState | null>(null);
  const drawingRef = useRef(false);
  const draftRef = useRef<WorldPoint[]>([]);
  const lastCanvasRef = useRef<[number, number] | null>(null);
  const dragRef = useRef<DragState | null>(null);

  const refusal = (): string | null => {
    if (!volume) return 'Load a series to draw.';
    if (!structure || !structureSetId) return 'Create or select a structure to draw.';
    if (structure.isLocked ?? false) return 'Unlock the selected structure to draw.';
    if (!viewport) return 'The view is not ready.';
    return null;
  };
  const drawable = active && refusal() === null;

  const outlines = useMemo(() => {
    if (!drawable || tool !== 'edit' || !volume || !structure) return [];
    try {
      return traceSectionOutlines(volume, structure.contours, planeOrientation, planePosition);
    } catch {
      return [];
    }
  }, [drawable, tool, volume, structure?.contours, planeOrientation, planePosition]);

  const toOverlay = (world: WorldPoint): [number, number] | null => {
    if (!viewport) return null;
    try {
      const [x, y] = viewport.worldToCanvas(world);
      return [x + canvasOffset[0], y + canvasOffset[1]];
    } catch {
      return null;
    }
  };

  const toWorld = (canvasPoint: [number, number]): WorldPoint | null => {
    if (!viewport) return null;
    try {
      const world = viewport.canvasToWorld(canvasPoint);
      const point: WorldPoint = [world[0], world[1], world[2]];
      point[planeAxis] = planePosition;
      return point;
    } catch {
      return null;
    }
  };

  const reset = () => {
    drawingRef.current = false;
    draftRef.current = [];
    lastCanvasRef.current = null;
    dragRef.current = null;
    setDraftPoints([]);
    setDrag(null);
  };

  const commit = (region: PlaneRegion, operation: PlaneOperation, label: string): boolean => {
    if (!volume || !structure || !structureSetId) return false;
    const result = applyPlaneEdit(structure.contours, frames, volume, planeOrientation, planePosition, region, operation);
    if (result.reachedSlices === 0) {
      setStatus('The edit reaches no image slice.');
      return false;
    }
    if (result.changedSlices === 0) {
      setStatus('Nothing changed.');
      return false;
    }
    if (!ContourEngine.replaceContours(structureSetId, structure.id, result.contours, label)) {
      setStatus('Unlock the selected structure before editing contours.');
      return false;
    }
    StructureSetManager.refreshVolume(structureSetId, structure.id, volume.spacing[2] || 1);
    setStatus(`${label} on ${structure.name}: ${result.changedSlices} slice${result.changedSlices === 1 ? '' : 's'} changed.`);
    return true;
  };

  // Brush and Eraser: the stroke sweeps a sphere, applied on release; add or remove is decided on the
  // section the view shows where the stroke starts (SRS-058).
  const stroke = useBrushStroke({
    enabled: drawable && (tool === 'brush' || tool === 'eraser'),
    tool,
    brushSizeMm,
    viewport,
    canvasOffset,
    toWorld,
    decide: (centre, radiusMm) => {
      if (!volume || !structure) return 'add';
      const section = buildPlaneSection(volume, structure.contours, planeOrientation, planePosition);
      if (!section) return 'add';
      const voxel = worldToContinuousVoxel(centre, volume);
      const horizontal = section.axes.horizontalVoxelAxis;
      const vertical = section.axes.verticalVoxelAxis;
      return strokeOperation(
        section.mask,
        section.horizontalSize,
        section.verticalSize,
        [voxel[horizontal], voxel[vertical]],
        [radiusMm / Math.abs(volume.spacing[horizontal]), radiusMm / Math.abs(volume.spacing[vertical])],
        false
      );
    },
    commit: (path, radiusMm, operation) => {
      commit({ kind: 'sweep', path, radiusMm }, operation, operation === 'add' ? 'Brushed' : 'Erased');
    },
  });

  const handles = useMemo<Handle[][]>(() => {
    void canvasOffset;
    return outlines.map((outline, loopIndex) => {
      const points = drag?.loopIndex === loopIndex ? drag.points : outline.points;
      return points.flatMap((point, index) => {
        const canvas = toOverlay(point);
        return canvas ? [{ key: `${loopIndex}-${index}-${canvas[0]}-${canvas[1]}`, canvas }] : [];
      });
    });
  }, [outlines, drag, viewport, canvasOffset[0], canvasOffset[1]]);

  const nearestVertex = (canvasPoint: [number, number]) => {
    const overlayPoint: [number, number] = [canvasPoint[0] + canvasOffset[0], canvasPoint[1] + canvasOffset[1]];
    let best: { loopIndex: number; index: number } | null = null;
    let bestDistance = VERTEX_RADIUS_PX;
    handles.forEach((loop, loopIndex) =>
      loop.forEach((handle, index) => {
        const distance = Math.hypot(handle.canvas[0] - overlayPoint[0], handle.canvas[1] - overlayPoint[1]);
        if (distance <= bestDistance) {
          best = { loopIndex, index };
          bestDistance = distance;
        }
      })
    );
    return best as { loopIndex: number; index: number } | null;
  };

  const nearestEdge = (canvasPoint: [number, number]) => {
    const overlayPoint: [number, number] = [canvasPoint[0] + canvasOffset[0], canvasPoint[1] + canvasOffset[1]];
    let best: { loopIndex: number; insertAt: number } | null = null;
    let bestDistance = EDGE_RADIUS_PX;
    handles.forEach((loop, loopIndex) =>
      loop.forEach((handle, index) => {
        const next = loop[(index + 1) % loop.length];
        const distance = distanceToSegment(overlayPoint, handle.canvas, next.canvas);
        if (distance <= bestDistance) {
          best = { loopIndex, insertAt: index + 1 };
          bestDistance = distance;
        }
      })
    );
    return best as { loopIndex: number; insertAt: number } | null;
  };

  // The outline as edited replaces the outline as shown: only the area between them changes.
  const commitOutlineChange = (loopIndex: number, after: WorldPoint[], label: string) => {
    if (!volume) return;
    const original = outlines[loopIndex];
    const others = outlines.filter((_, index) => index !== loopIndex).map((outline) => outline.points);
    if (!outlineIsValid(volume, planeOrientation, after, others)) {
      setStatus('That edit would make the outline cross itself or another outline.');
      return;
    }
    commit({ kind: 'change', before: original.points, after, isHole: original.isHole }, 'add', label);
  };

  const finishOutline = (points: WorldPoint[], subtract = false) => {
    reset();
    if (points.length < 3) {
      setStatus('Contour too short. Drag a larger closed shape.');
      return;
    }
    commit({ kind: 'outline', points }, subtract ? 'subtract' : 'add', subtract ? 'Removed outline' : 'Added outline');
  };

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    const reason = refusal();
    if (reason) {
      setStatus(reason);
      return;
    }
    const canvasPoint = getCanvasPoint(event);
    if (!canvasPoint) return;
    const world = toWorld(canvasPoint);
    if (!world || !viewport) return;

    if (tool === 'brush' || tool === 'eraser') {
      stroke.onPointerDown(event, canvasPoint);
      return;
    }

    if (tool === 'polygon') {
      if (draftRef.current.length >= 3 && event.detail >= 2) {
        finishOutline(draftRef.current, event.shiftKey);
        return;
      }
      draftRef.current = [...draftRef.current, world];
      setDraftPoints(draftRef.current);
      setStatus(`${draftRef.current.length} polygon vertices. Enter or double-click saves.`);
      return;
    }

    if (tool === 'freehand') {
      drawingRef.current = true;
      lastCanvasRef.current = canvasPoint;
      draftRef.current = [world];
      setDraftPoints(draftRef.current);
      setStatus('Drawing contour... Release to save. Esc cancels.');
      event.currentTarget.setPointerCapture?.(event.pointerId);
      return;
    }

    if (tool === 'edit') {
      const vertex = nearestVertex(canvasPoint);
      if (event.shiftKey && vertex) {
        const points = outlines[vertex.loopIndex].points;
        if (points.length <= 3) {
          setStatus('Contour needs at least 3 vertices.');
          return;
        }
        commitOutlineChange(vertex.loopIndex, points.filter((_, index) => index !== vertex.index), `Deleted vertex ${vertex.index + 1}`);
        return;
      }
      if (vertex) {
        const state: DragState = {
          loopIndex: vertex.loopIndex,
          vertex: vertex.index,
          points: [...outlines[vertex.loopIndex].points],
        };
        dragRef.current = state;
        drawingRef.current = true;
        setDrag(state);
        event.currentTarget.setPointerCapture?.(event.pointerId);
        setStatus(`Editing vertex ${vertex.index + 1}. Release to save.`);
        return;
      }
      setStatus('Drag a vertex, double-click an edge to insert, or Shift-click a vertex to delete.');
    }
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const canvasPoint = getCanvasPoint(event);
    if (!canvasPoint) return;
    stroke.onPointerMove(canvasPoint);
    if (!drawingRef.current) return;
    const world = toWorld(canvasPoint);
    if (!world) return;

    if (tool === 'edit' && dragRef.current) {
      const state = dragRef.current;
      const points = state.points.map((point, index) => (index === state.vertex ? world : point));
      const next: DragState = { ...state, points };
      dragRef.current = next;
      setDrag(next);
      return;
    }

    const last = lastCanvasRef.current;
    if (tool === 'freehand' && last && Math.hypot(canvasPoint[0] - last[0], canvasPoint[1] - last[1]) >= 1) {
      draftRef.current = [...draftRef.current, world];
      lastCanvasRef.current = canvasPoint;
      setDraftPoints(draftRef.current);
    }
  };

  const onPointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (stroke.onPointerUp()) return;
    if (!drawingRef.current) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    const state = dragRef.current;
    const points = draftRef.current;
    reset();
    if (tool === 'edit' && state) {
      commitOutlineChange(state.loopIndex, state.points, `Moved vertex ${state.vertex + 1}`);
      return;
    }
    if (tool === 'freehand') finishOutline(points, event.shiftKey);
  };

  const onEdgeDoubleClick = (event: { clientX: number; clientY: number }, toCanvas: (x: number, y: number) => [number, number] | null) => {
    if (!active || tool !== 'edit' || refusal()) return false;
    const canvasPoint = toCanvas(event.clientX, event.clientY);
    if (!canvasPoint) return false;
    const edge = nearestEdge(canvasPoint);
    const world = toWorld(canvasPoint);
    if (!edge || !world) {
      setStatus('Double-click closer to a contour edge to insert a vertex.');
      return true;
    }
    const points = outlines[edge.loopIndex].points;
    commitOutlineChange(
      edge.loopIndex,
      [...points.slice(0, edge.insertAt), world, ...points.slice(edge.insertAt)],
      `Inserted vertex ${edge.insertAt + 1}`
    );
    return true;
  };

  const finishPolygon = (subtract = false): boolean => {
    if (!active || tool !== 'polygon' || draftRef.current.length < 3) return false;
    finishOutline(draftRef.current, subtract);
    return true;
  };

  const cancel = (): boolean => {
    const had = stroke.cancel() || drawingRef.current || draftRef.current.length > 0;
    if (had) reset();
    return had;
  };

  const draftPath = useMemo(() => {
    const points = drag ? drag.points : draftPoints;
    if (!active || points.length < 2) return '';
    try {
      return `${projectContourToCanvasPath(flattenWorldPoints(points), (world) => toOverlay(world) ?? [0, 0])} Z`;
    } catch {
      return '';
    }
  }, [active, drag, draftPoints, viewport, canvasOffset[0], canvasOffset[1]]);

  const hint = (): string | null => {
    const reason = refusal();
    if (reason) return reason;
    const byTool: Record<string, string> = {
      freehand: `Drag on the ${planeName} view to draw a contour. Hold Shift to remove the shape.`,
      polygon: `Click vertices on the ${planeName} view. Enter or double-click saves.`,
      brush: `Drag to paint on the ${planeName} view. Starting outside the edge pushes it in. Shift erases. Shift+wheel or [ ] sizes.`,
      eraser: `Drag to erase on the ${planeName} view. Shift+wheel or [ ] sizes.`,
      edit: outlines.length > 0
        ? 'Drag vertices. Double-click edge inserts. Shift-click vertex deletes.'
        : `No contour of this structure on this ${planeName} plane to edit.`,
    };
    return byTool[tool] ?? null;
  };

  return {
    active,
    handles: tool === 'edit' && active && drawable ? handles.flat() : [],
    draftPath,
    brushCircle: stroke.circle,
    strokePreview: stroke.preview,
    hint,
    clearHover: stroke.clearHover,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onEdgeDoubleClick,
    finishPolygon,
    cancel,
  };
}
