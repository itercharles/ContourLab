import { useEffect, useMemo, useRef, useState } from 'react';
import type { MeasurementAnnotation, MeasurementKind } from '@contourlab/shared-types';
import { ContourEngine } from '../../core/contouring/ContourEngine';
import {
  findContourOnFrame,
  flattenWorldPoints,
  isContourOnFrame,
  projectContourToCanvasPath,
  type WorldPoint,
} from '../../core/contouring/contourOverlayUtils';
import { clearCurrentSlice, sliceActionBlock } from '../../core/contouring/sliceActions';
import { pickStructureAtPoint, type PickCandidate } from '../../core/contouring/structurePicking';
import { buildMprMaskBoundaryPath } from '../../core/contouring/contourMaskReslice';
import { ViewportManager } from '../../core/rendering/ViewportManager';
import { NO_MEASUREMENTS, useMeasurementStore } from '../../core/store/measurementStore';
import { useStructureStore } from '../../core/store/structureStore';
import { useAxialSliceStore } from '../../core/store/axialSliceStore';
import { canEditContours, useUIStore } from '../../core/store/uiStore';
import { useStructuresLoading } from '../../core/contouring/structureGuard';
import { imagesPending, useVolumeStore } from '../../core/store/volumeStore';
import { StructureSetManager } from '../../core/structures/StructureSetManager';
import { logClientDebug } from '../../core/debug/clientDebugLog';
import {
  calculateAngleDeg,
  calculateDistanceMm,
  calculatePolygonAreaMm2,
  sampleNearestVoxelValue,
  type WorldPoint as MeasurementWorldPoint,
} from '../../core/measurement/measurementUtils';
import { isEditableTarget } from '../../core/input/isEditableTarget';
import { usePlaneEdit } from './usePlaneEdit';
import { useBrushStroke } from './useBrushStroke';
import BrushStrokeLayer from './BrushStrokeLayer';
import {
  applySliceEdit,
  outlineTouchesSlice,
  sliceMaskAt,
  strokeOperation,
  type SliceOperation,
} from '../../core/contouring/sliceEdit';
import { sliceTolerance as halfSlice } from '../../core/contouring/sliceMask';
import { nearestSliceIndex } from '../../core/dicom/sliceGrid';
import { worldToContinuousVoxel } from '../../core/rendering/threeDGeometry';

interface VolumeViewportLike {
  canvasToWorld: (canvasPoint: [number, number]) => [number, number, number];
  worldToCanvas: (worldPoint: [number, number, number]) => [number, number];
  getIntensityFromWorld?: (worldPoint: [number, number, number]) => number | undefined;
  getCamera?: () => {
    focalPoint?: [number, number, number];
    position?: [number, number, number];
    parallelScale?: number;
  };
  getZoom?: () => number;
}

interface ContourOverlayProps {
  viewportId: string;
  viewportElement: HTMLDivElement | null;
  orientation: 'AXIAL' | 'SAGITTAL' | 'CORONAL';
}

interface RenderableContour {
  path: string;
  color: string;
  strokeWidth: number;
}

interface EditablePoint {
  index: number;
  canvas: [number, number];
  world: WorldPoint;
}

interface SliceFrame {
  sopInstanceUID: string;
  sliceLocation: number;
}

interface CanvasMetrics {
  viewportWidth: number;
  viewportHeight: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
}

function formatMeasurementKindLabel(kind: MeasurementKind): string {
  switch (kind) {
    case 'hu':
      return 'HU probe';
    case 'distance':
      return 'distance measurement';
    case 'angle':
      return 'angle measurement';
    case 'area':
      return 'area measurement';
  }
}

export default function ContourOverlay({
  viewportId,
  viewportElement,
  orientation,
}: ContourOverlayProps) {
  const activeTool = useUIStore((state) => state.activeTool);
  const activeSeriesUID = useVolumeStore((state) => state.activeSeriesUID);
  const loadedSeries = useVolumeStore((state) => state.loadedSeries);
  const structureSets = useStructureStore((state) => state.structureSets);
  const activeStructureSetId = useStructureStore((state) => state.activeStructureSetId);
  const activeStructureId = useStructureStore((state) => state.activeStructureId);
  const brushSizeMm = useUIStore((state) => state.brushSizeMm);
  const workflowStage = useUIStore((state) => state.workflowStage);
  const structuresLoading = useStructuresLoading();
  const waitingForImages = useVolumeStore(imagesPending);
  // Every view hears the keys; those that remove a measurement are for the view in use.
  const isViewInUse = useUIStore((state) => (state.maximizedViewport ?? state.activeViewport ?? 'AXIAL') === orientation);

  const [revision, setRevision] = useState(0);
  const [draftPoints, setDraftPoints] = useState<WorldPoint[]>([]);
  const [measurementDraftPoints, setMeasurementDraftPoints] = useState<MeasurementWorldPoint[]>([]);
  const measurements: MeasurementAnnotation[] = useMeasurementStore(
    (state) => (activeSeriesUID ? state.bySeries[activeSeriesUID]?.[viewportId] : undefined) ?? NO_MEASUREMENTS
  );
  const measurementNotice = useMeasurementStore((state) => state.notice);
  const [selectedMeasurementId, setSelectedMeasurementId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const drawingRef = useRef(false);
  const editingPointIndexRef = useRef<number | null>(null);
  const editPointsRef = useRef<WorldPoint[]>([]);
  const draftPointsRef = useRef<WorldPoint[]>([]);
  const lastCanvasPointRef = useRef<[number, number] | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const isMeasurementTool = [
    'measureDistance',
    'measureAngle',
    'measureArea',
    'huProbe',
  ].includes(activeTool);

  const clearDraft = (message?: string) => {
    drawingRef.current = false;
    editingPointIndexRef.current = null;
    editPointsRef.current = [];
    lastCanvasPointRef.current = null;
    draftPointsRef.current = [];
    setDraftPoints([]);
    setMeasurementDraftPoints([]);
    if (message) {
      setStatusMessage(message);
    }
  };

  const deleteMeasurement = (measurementId: string | null | undefined) => {
    if (!measurementId) return false;

    const measurement = measurements.find((entry) => entry.id === measurementId);
    if (!measurement) return false;

    if (activeSeriesUID) {
      useMeasurementStore.getState().remove(activeSeriesUID, viewportId, measurementId);
    }
    setSelectedMeasurementId((current) => (current === measurementId ? null : current));
    setStatusMessage(`Removed ${formatMeasurementKindLabel(measurement.kind)}.`);
    logClientDebug(
      'ContourOverlay',
      `measurement:remove viewport=${viewportId} kind=${measurement.kind} id=${measurement.id}`
    );
    return true;
  };

  // Only a measurement the user can see is removed: the selected one, else the latest on this plane.
  const deleteShownMeasurement = () => {
    const target = shownMeasurements.find((entry) => entry.id === selectedMeasurementId) ?? shownMeasurements.at(-1);
    if (target) deleteMeasurement(target.id);
    else setStatusMessage('No measurement on the plane shown to remove.');
  };

  useEffect(() => {
    if (!viewportElement) return;

    const update = () => setRevision((value) => value + 1);
    viewportElement.addEventListener('CORNERSTONE_IMAGE_RENDERED', update);
    viewportElement.addEventListener('CORNERSTONE_CAMERA_MODIFIED', update);

    return () => {
      viewportElement.removeEventListener('CORNERSTONE_IMAGE_RENDERED', update);
      viewportElement.removeEventListener('CORNERSTONE_CAMERA_MODIFIED', update);
    };
  }, [viewportElement]);

  const viewport = useMemo(() => {
    void revision;
    return ViewportManager.getRenderingEngine()?.getViewport(viewportId) as
      | VolumeViewportLike
      | undefined;
  }, [revision, viewportId]);

  useEffect(() => {
    setSelectedMeasurementId(null);
    setMeasurementDraftPoints([]);
  }, [activeSeriesUID]);

  // A measurement is made in one view; what was begun in a view the user has left is dropped.
  useEffect(() => {
    if (!isViewInUse) setMeasurementDraftPoints([]);
  }, [isViewInUse]);

  useEffect(() => {
    if (!measurementNotice) return;
    setStatusMessage(measurementNotice);
    useMeasurementStore.getState().setNotice(null);
  }, [measurementNotice]);

  const canvasMetrics = useMemo<CanvasMetrics>(() => {
    if (!viewportElement) {
      return {
        viewportWidth: 0,
        viewportHeight: 0,
        offsetX: 0,
        offsetY: 0,
        width: 0,
        height: 0,
      };
    }

    const canvas = viewportElement.querySelector('canvas');
    if (!(canvas instanceof HTMLCanvasElement)) {
      return {
        viewportWidth: viewportElement.clientWidth,
        viewportHeight: viewportElement.clientHeight,
        offsetX: 0,
        offsetY: 0,
        width: viewportElement.clientWidth,
        height: viewportElement.clientHeight,
      };
    }

    const viewportRect = viewportElement.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();

    return {
      viewportWidth: viewportRect.width,
      viewportHeight: viewportRect.height,
      offsetX: canvasRect.left - viewportRect.left,
      offsetY: canvasRect.top - viewportRect.top,
      width: canvasRect.width,
      height: canvasRect.height,
    };
  }, [revision, viewportElement]);

  const activeSeries = activeSeriesUID
    ? loadedSeries.find((series) => series.seriesUID === activeSeriesUID)
    : undefined;

  const activeStructureSet = useMemo(() => {
    return structureSets.find(
      (structureSet) =>
        structureSet.id === activeStructureSetId &&
        structureSet.referencedSeriesUID === activeSeriesUID
    );
  }, [activeSeriesUID, activeStructureSetId, structureSets]);

  const activeStructure = activeStructureSet?.structures.find(
    (structure) => structure.id === activeStructureId
  );

  const focalPoint = useMemo<[number, number, number]>(() => {
    try {
      return viewport?.getCamera?.()?.focalPoint ?? [0, 0, 0];
    } catch {
      return [0, 0, 0];
    }
  }, [viewport, revision]);
  const focalPointZ = focalPoint[2];

  // A measurement belongs to the plane it was placed on: on another one its value would be read for the
  // wrong anatomy. One that runs between planes is shown on each plane that holds one of its points.
  const shownMeasurements = useMemo(() => {
    const axis = { SAGITTAL: 0, CORONAL: 1, AXIAL: 2 }[orientation];
    const halfStep = (activeSeries?.volume.spacing[axis] || 1) / 2;
    return measurements.filter((measurement) =>
      measurement.points.some((point) => Math.abs(point[axis] - focalPoint[axis]) <= halfStep)
    );
  }, [activeSeries, focalPoint, measurements, orientation]);

  const currentFrame = useMemo(() => {
    const sourceInstances = activeSeries?.series.instances ?? [];
    // Use imagePositionZ (LPS z from ImagePositionPatient[2]) when available so
    // that FFS scans (where DICOM SliceLocation tag sign is flipped vs LPS z)
    // match correctly against focalPointZ (which Cornerstone3D always returns in LPS).
    const instances: SliceFrame[] = sourceInstances.flatMap((instance) => {
      const z = instance.imagePositionZ ?? instance.sliceLocation;
      return Number.isFinite(z) ? [{ sopInstanceUID: instance.sopInstanceUID, sliceLocation: z as number }] : [];
    });
    if (instances.length === 0) return undefined;

    // The same rule as for the image each plane shows, so contour and image are of one slice.
    return instances[nearestSliceIndex(instances.map((frame) => frame.sliceLocation), focalPointZ)];
  }, [activeSeries, focalPointZ]);

  const currentSlicePosition = currentFrame?.sliceLocation ?? focalPointZ;
  const sliceTolerance = activeSeries ? halfSlice(activeSeries.volume) : 0.5;
  const publishAxialSlice = useAxialSliceStore((state) => state.publish);
  const activeContourOnSlice = useMemo(
    () => activeStructure
      ? findContourOnFrame(
          activeStructure.contours,
          currentFrame?.sopInstanceUID,
          currentSlicePosition,
          sliceTolerance
        )
      : undefined,
    [activeStructure, currentFrame?.sopInstanceUID, currentSlicePosition, sliceTolerance]
  );
  const editable = canEditContours(workflowStage) && !structuresLoading && !waitingForImages;
  const isContourEditTool = editable && ['edit', 'freehand', 'polygon', 'brush', 'eraser'].includes(activeTool);
  const canMeasure = isMeasurementTool && !waitingForImages && !!viewport && !!activeSeries;
  const isInteractiveTool = isContourEditTool || isMeasurementTool;
  const isSelectTool = activeTool === 'pointer' && orientation === 'AXIAL';

  const imageFrames = useMemo<SliceFrame[]>(
    () =>
      (activeSeries?.series.instances ?? []).flatMap((instance) => {
        const z = instance.imagePositionZ ?? instance.sliceLocation;
        return Number.isFinite(z) ? [{ sopInstanceUID: instance.sopInstanceUID, sliceLocation: z as number }] : [];
      }),
    [activeSeries]
  );
  useEffect(() => {
    if (orientation !== 'AXIAL') return;
    publishAxialSlice(
      currentFrame
        ? { sopInstanceUID: currentFrame.sopInstanceUID, slicePosition: currentFrame.sliceLocation, tolerance: sliceTolerance }
        : null,
      imageFrames
    );
  }, [orientation, currentFrame, imageFrames, sliceTolerance, publishAxialSlice]);

  useEffect(() => {
    if (orientation !== 'AXIAL') return undefined;
    return () => publishAxialSlice(null, []);
  }, [orientation, publishAxialSlice]);
  const planeEdit = usePlaneEdit({
    orientation,
    toolActive: isContourEditTool,
    tool: activeTool,
    brushSizeMm,
    viewport,
    canvasOffset: [canvasMetrics.offsetX, canvasMetrics.offsetY],
    volume: activeSeries?.volume,
    frames: imageFrames,
    planePosition: focalPoint[orientation === 'CORONAL' ? 1 : 0],
    structureSetId: activeStructureSet?.id,
    structure: activeStructure,
    getCanvasPoint: (event) => getCanvasPointFromClient(event.clientX, event.clientY),
    setStatus: setStatusMessage,
  });

  // Brush and Eraser on the axial view: the stroke sweeps a circle over the slice shown.
  const axialStroke = useBrushStroke({
    enabled:
      orientation === 'AXIAL' &&
      editable &&
      (activeTool === 'brush' || activeTool === 'eraser') &&
      !!viewport &&
      !!activeSeries &&
      !!currentFrame &&
      !!activeStructureSet &&
      !!activeStructure &&
      !(activeStructure.isLocked ?? false),
    tool: activeTool,
    brushSizeMm,
    viewport,
    canvasOffset: [canvasMetrics.offsetX, canvasMetrics.offsetY],
    toWorld: (canvasPoint) => {
      if (!viewport) return null;
      try {
        const world = viewport.canvasToWorld(canvasPoint);
        return [world[0], world[1], currentSlicePosition];
      } catch {
        return null;
      }
    },
    decide: (centre, radiusMm) => {
      if (!activeSeries || !activeStructure) return 'add';
      const volume = activeSeries.volume;
      const voxel = worldToContinuousVoxel(centre, volume);
      return strokeOperation(
        sliceMaskAt(activeStructure.contours, volume, currentSlicePosition),
        volume.dimensions[0],
        volume.dimensions[1],
        [voxel[0], voxel[1]],
        [radiusMm / Math.abs(volume.spacing[0]), radiusMm / Math.abs(volume.spacing[1])],
        false
      );
    },
    commit: (path, radiusMm, operation) => commitSliceRegion({ kind: 'sweep', path, radiusMm }, operation, operation === 'add' ? 'Brushed' : 'Erased'),
  });

  const dropUnfinished = () => {
    clearDraft();
    axialStroke.cancel();
    planeEdit.cancel();
  };

  // What was begun on one image set must not be finished on another one, nor on a structure set loaded since.
  useEffect(dropUnfinished, [activeSeriesUID]);

  useEffect(() => {
    if (!isInteractiveTool) dropUnfinished();
  }, [isInteractiveTool]);

  useEffect(() => {
    if (!isInteractiveTool) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;

      if (event.key === 'Escape' && axialStroke.cancel()) {
        event.preventDefault();
        setStatusMessage('Stroke cancelled.');
        return;
      }

      if (event.key === 'Escape' && planeEdit.cancel()) {
        event.preventDefault();
        setStatusMessage('Contour cancelled.');
        return;
      }

      if (event.key === 'Enter' && planeEdit.finishPolygon(event.shiftKey)) {
        event.preventDefault();
        return;
      }

      if (event.key === 'Escape' && (drawingRef.current || draftPointsRef.current.length > 0)) {
        event.preventDefault();
        logClientDebug('ContourOverlay', `pointercancel:escape viewport=${viewportId}`);
        clearDraft('Contour cancelled.');
        return;
      }

      if (event.key === 'Escape' && measurementDraftPoints.length > 0) {
        event.preventDefault();
        setMeasurementDraftPoints([]);
        setStatusMessage('Measurement cancelled.');
        return;
      }

      if (
        event.key === 'Escape' &&
        isMeasurementTool &&
        isViewInUse &&
        measurementDraftPoints.length === 0 &&
        measurements.length > 0
      ) {
        event.preventDefault();
        deleteShownMeasurement();
        return;
      }

      if (event.key === 'Enter' && activeTool === 'polygon' && draftPointsRef.current.length >= 3) {
        event.preventDefault();
        finishDrawing(undefined, event.shiftKey);
        return;
      }

      if (event.key === 'Enter' && activeTool === 'measureArea' && measurementDraftPoints.length >= 3) {
        event.preventDefault();
        commitMeasurement('area', measurementDraftPoints);
        setMeasurementDraftPoints([]);
        return;
      }

      if (
        (event.key === 'Delete' || event.key === 'Backspace') &&
        isMeasurementTool &&
        isViewInUse &&
        measurementDraftPoints.length === 0 &&
        measurements.length > 0
      ) {
        event.preventDefault();
        deleteShownMeasurement();
        return;
      }

      // Every view mounts this overlay and hears the key; the slice it clears is the axial one.
      if (
        event.key === 'Delete' &&
        orientation === 'AXIAL' &&
        isContourEditTool &&
        activeTool !== 'edit' &&
        !drawingRef.current
      ) {
        event.preventDefault();
        const { activeViewport, maximizedViewport, setSliceActionMessage } = useUIStore.getState();
        const blocked = sliceActionBlock(activeViewport, maximizedViewport);
        setSliceActionMessage(blocked ? { ok: false, message: blocked } : clearCurrentSlice());
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeTool,
    isContourEditTool,
    isInteractiveTool,
    isMeasurementTool,
    isViewInUse,
    measurementDraftPoints,
    measurements,
    orientation,
    selectedMeasurementId,
    shownMeasurements,
    viewportId,
  ]);

  const renderableContours = useMemo(() => {
    void revision;
    if (!viewport || !activeStructureSet) {
      return [] as RenderableContour[];
    }

    const worldToOverlayCanvas = (worldPoint: [number, number, number]) => {
      const [x, y] = viewport.worldToCanvas(worldPoint);
      return [x + canvasMetrics.offsetX, y + canvasMetrics.offsetY] as [number, number];
    };

    if (orientation === 'SAGITTAL' || orientation === 'CORONAL') {
      if (!activeSeries) return [] as RenderableContour[];
      const planePosition = focalPoint[orientation === 'SAGITTAL' ? 0 : 1];

      const considered: Array<{ structureId: string; pathLength: number }> = [];
      const result = activeStructureSet.structures
        .filter((structure) => structure.isVisible ?? true)
        .flatMap((structure) => {
          const color = `rgb(${structure.color.join(', ')})`;
          try {
            const path = buildMprMaskBoundaryPath(
              activeSeries.volume,
              structure.contours,
              orientation,
              planePosition,
              worldToOverlayCanvas
            );
            considered.push({ structureId: structure.id, pathLength: path.length });
            if (!path) return [];
            return [{
              path,
              color,
              strokeWidth: structure.id === activeStructureId ? 2 : 1.25,
            }];
          } catch (error) {
            console.warn('mpr reslice failed', { orientation, structureId: structure.id, error });
            return [];
          }
        });
      const emitted = result.length;
      if (considered.length > 0 && emitted === 0) {
        console.debug('mpr reslice produced no paths', {
          orientation,
          planePosition,
          considered: considered.length,
          structures: considered,
        });
      }
      return result;
    }

    return activeStructureSet.structures
      .filter((structure) => structure.isVisible ?? true)
      .flatMap((structure) => {
        const color = `rgb(${structure.color.join(', ')})`;
        return structure.contours
          .filter((contour) =>
            isContourOnFrame(
              contour,
              currentFrame?.sopInstanceUID,
              currentSlicePosition,
              sliceTolerance
            )
          )
          .flatMap((contour) => {
            try {
              return [{
                path: `${projectContourToCanvasPath(contour.points, worldToOverlayCanvas)} Z`,
                color,
                strokeWidth: structure.id === activeStructureId ? 2 : 1.25,
              }];
            } catch {
              return [];
            }
          });
      });
  }, [
    activeSeries,
    activeStructureId,
    activeStructureSet,
    canvasMetrics.offsetX,
    canvasMetrics.offsetY,
    currentFrame?.sopInstanceUID,
    currentSlicePosition,
    focalPoint,
    orientation,
    revision,
    sliceTolerance,
    viewport,
  ]);

  const draftPath = useMemo(() => {
    void revision;
    if (!viewport || draftPoints.length < 2) return '';

    try {
      const worldToOverlayCanvas = (worldPoint: [number, number, number]) => {
        const [x, y] = viewport.worldToCanvas(worldPoint);
        return [x + canvasMetrics.offsetX, y + canvasMetrics.offsetY] as [number, number];
      };

      return `${projectContourToCanvasPath(
        flattenWorldPoints(draftPoints),
        worldToOverlayCanvas
      )} Z`;
    } catch {
      return '';
    }
  }, [canvasMetrics.offsetX, canvasMetrics.offsetY, draftPoints, revision, viewport]);

  const projectMeasurementPoint = (worldPoint: MeasurementWorldPoint): [number, number] | null => {
    if (!viewport) return null;
    try {
      const [x, y] = viewport.worldToCanvas(worldPoint);
      return [x + canvasMetrics.offsetX, y + canvasMetrics.offsetY];
    } catch {
      return null;
    }
  };

  const renderableMeasurements = useMemo(() => {
    void revision;
    return shownMeasurements.flatMap((measurement) => {
      const canvasPoints = measurement.points
        .map(projectMeasurementPoint)
        .filter((point): point is [number, number] => Boolean(point));
      if (canvasPoints.length === 0) return [];
      return [{ ...measurement, canvasPoints }];
    });
  }, [canvasMetrics.offsetX, canvasMetrics.offsetY, revision, shownMeasurements, viewport]);

  const measurementDraftCanvasPoints = useMemo(() => {
    void revision;
    return measurementDraftPoints
      .map(projectMeasurementPoint)
      .filter((point): point is [number, number] => Boolean(point));
  }, [canvasMetrics.offsetX, canvasMetrics.offsetY, measurementDraftPoints, revision, viewport]);

  const editablePoints = useMemo(() => {
    void revision;
    if (orientation !== 'AXIAL' || !viewport || activeTool !== 'edit' || !activeContourOnSlice) {
      return [] as EditablePoint[];
    }

    const points: EditablePoint[] = [];
    for (let index = 0; index < activeContourOnSlice.points.length; index += 3) {
      const world: WorldPoint = [
        activeContourOnSlice.points[index],
        activeContourOnSlice.points[index + 1],
        activeContourOnSlice.points[index + 2],
      ];
      try {
        const [x, y] = viewport.worldToCanvas(world);
        points.push({
          index: index / 3,
          canvas: [x, y],
          world,
        });
      } catch {
        // Ignore points that cannot be projected by the active viewport.
      }
    }
    return points;
  }, [activeContourOnSlice, activeTool, orientation, revision, viewport]);

  const isDrawable =
    orientation === 'AXIAL' &&
    isContourEditTool &&
    !!viewport &&
    !!activeSeries &&
    !!currentFrame &&
    !!activeStructureSet &&
    !!activeStructure &&
    !(activeStructure.isLocked ?? false);

  useEffect(() => {
    logClientDebug(
      'ContourOverlay',
      [
        `viewport=${viewportId}`,
        `tool=${activeTool}`,
        `drawable=${isDrawable ? 'yes' : 'no'}`,
        `series=${activeSeriesUID ?? 'none'}`,
        `set=${activeStructureSet?.id ?? 'none'}`,
        `structure=${activeStructure?.id ?? 'none'}`,
        `locked=${activeStructure?.isLocked ? 'yes' : 'no'}`,
        `slice=${currentSlicePosition.toFixed(2)}`,
        `frame=${currentFrame?.sopInstanceUID ?? 'none'}`,
        `viewport=${canvasMetrics.viewportWidth.toFixed(1)}x${canvasMetrics.viewportHeight.toFixed(1)}`,
        `canvas=${canvasMetrics.width.toFixed(1)}x${canvasMetrics.height.toFixed(1)}`,
        `offset=${canvasMetrics.offsetX.toFixed(1)},${canvasMetrics.offsetY.toFixed(1)}`,
      ].join(' ')
    );
  }, [
    canvasMetrics.viewportHeight,
    canvasMetrics.viewportWidth,
    activeSeriesUID,
    canvasMetrics.height,
    canvasMetrics.offsetX,
    canvasMetrics.offsetY,
    canvasMetrics.width,
    currentFrame?.sopInstanceUID,
    currentSlicePosition,
    activeStructure?.id,
    activeStructure?.isLocked,
    activeStructureSet?.id,
    activeTool,
    isDrawable,
    viewportId,
  ]);

  useEffect(() => {
    if (orientation !== 'AXIAL' && isContourEditTool) {
      setStatusMessage(planeEdit.hint());
      return;
    }

    if (orientation !== 'AXIAL' || !isContourEditTool) {
      if (isMeasurementTool) {
        const messageByTool: Partial<Record<typeof activeTool, string>> = {
          measureDistance: 'Measure distance: click two points.',
          measureAngle: 'Measure angle: click three points.',
          measureArea: 'Measure area: click vertices. Enter or double-click closes.',
          huProbe: 'HU probe: click one image point.',
        };
        setStatusMessage(activeSeries ? messageByTool[activeTool] ?? null : 'Load a series to measure.');
        return;
      }
      setStatusMessage(null);
      return;
    }

    if (!activeSeries) {
      setStatusMessage('Load a series to draw.');
    } else if (!currentFrame) {
      setStatusMessage('Current slice metadata is unavailable.');
    } else if (!activeStructureSet || !activeStructure) {
      setStatusMessage('Create or select a structure to draw.');
    } else if (activeStructure.isLocked ?? false) {
      setStatusMessage('Unlock the selected structure to draw.');
    } else {
      const messageByTool: Partial<Record<typeof activeTool, string>> = {
        freehand: 'Drag to draw · Shift removes',
        edit: activeContourOnSlice
          ? 'Drag vertices. Double-click edge inserts. Shift-click vertex deletes.'
          : 'No active contour on this slice to edit.',
        polygon: 'Click vertices · Enter saves · Shift+Enter removes',
        brush: 'Drag to paint · Shift erases · Shift+wheel sizes',
        eraser: 'Drag to erase · Shift+wheel sizes',
      };
      setStatusMessage(messageByTool[activeTool] ?? 'Edit contour on the axial view.');
    }
  }, [activeContourOnSlice, activeSeries, activeStructure, activeStructureSet, activeTool, currentFrame, isContourEditTool, isMeasurementTool, orientation, planeEdit.handles.length]);

  const getCanvasPointFromClient = (clientX: number, clientY: number): [number, number] | null => {
    const svg = svgRef.current;
    if (!svg) return null;

    const rect = svg.getBoundingClientRect();
    const rawX = clientX - rect.left - canvasMetrics.offsetX;
    const rawY = clientY - rect.top - canvasMetrics.offsetY;
    const clampedX = Math.min(Math.max(rawX, 0), canvasMetrics.width);
    const clampedY = Math.min(Math.max(rawY, 0), canvasMetrics.height);

    return [clampedX, clampedY];
  };

  const getCanvasPoint = (event: React.PointerEvent<SVGSVGElement>): [number, number] | null =>
    getCanvasPointFromClient(event.clientX, event.clientY);

  const appendPoint = (canvasPoint: [number, number]) => {
    if (!viewport) return;

    try {
      const worldPoint = viewport.canvasToWorld(canvasPoint);
      const point: WorldPoint = [worldPoint[0], worldPoint[1], currentSlicePosition];
      draftPointsRef.current = [...draftPointsRef.current, point];
      setDraftPoints(draftPointsRef.current);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logClientDebug(
        'ContourOverlay',
        `appendPoint:error viewport=${viewportId} x=${canvasPoint[0].toFixed(1)} y=${canvasPoint[1].toFixed(1)} ${message}`
      );
    }
  };

  const appendInterpolatedPoints = (from: [number, number], to: [number, number]) => {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const distance = Math.sqrt(dx * dx + dy * dy);
    const stepSize = 3;
    const steps = Math.max(1, Math.ceil(distance / stepSize));

    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      appendPoint([
        from[0] + dx * t,
        from[1] + dy * t,
      ]);
    }
  };

  const distanceToSegment = (
    point: [number, number],
    start: [number, number],
    end: [number, number]
  ): number => {
    const dx = end[0] - start[0];
    const dy = end[1] - start[1];
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) return Math.hypot(point[0] - start[0], point[1] - start[1]);
    const t = Math.max(0, Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / lengthSquared));
    return Math.hypot(point[0] - (start[0] + t * dx), point[1] - (start[1] + t * dy));
  };

  const findNearestEditablePoint = (canvasPoint: [number, number], radius = 8): EditablePoint | null => {
    let nearest: EditablePoint | null = null;
    let nearestDistance = radius;
    for (const point of editablePoints) {
      const distance = Math.hypot(point.canvas[0] - canvasPoint[0], point.canvas[1] - canvasPoint[1]);
      if (distance <= nearestDistance) {
        nearest = point;
        nearestDistance = distance;
      }
    }
    return nearest;
  };

  const findNearestEditableSegment = (canvasPoint: [number, number], radius = 8): number | null => {
    if (editablePoints.length < 3) return null;

    let nearestIndex: number | null = null;
    let nearestDistance = radius;
    for (let index = 0; index < editablePoints.length; index += 1) {
      const start = editablePoints[index].canvas;
      const end = editablePoints[(index + 1) % editablePoints.length].canvas;
      const distance = distanceToSegment(canvasPoint, start, end);
      if (distance <= nearestDistance) {
        nearestIndex = index + 1;
        nearestDistance = distance;
      }
    }
    return nearestIndex;
  };

  const canvasPointToWorld = (canvasPoint: [number, number]): WorldPoint | null => {
    if (!viewport) return null;
    try {
      const worldPoint = viewport.canvasToWorld(canvasPoint);
      return [worldPoint[0], worldPoint[1], currentSlicePosition];
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logClientDebug(
        'ContourOverlay',
        `edit:point:error viewport=${viewportId} x=${canvasPoint[0].toFixed(1)} y=${canvasPoint[1].toFixed(1)} ${message}`
      );
      return null;
    }
  };

  const canvasPointToMeasurementWorld = (canvasPoint: [number, number]): MeasurementWorldPoint | null => {
    if (!viewport) return null;
    try {
      const worldPoint = viewport.canvasToWorld(canvasPoint);
      return [worldPoint[0], worldPoint[1], worldPoint[2]];
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logClientDebug(
        'ContourOverlay',
        `measurement:point:error viewport=${viewportId} x=${canvasPoint[0].toFixed(1)} y=${canvasPoint[1].toFixed(1)} ${message}`
      );
      return null;
    }
  };

  const formatMeasurementLabel = (kind: MeasurementKind, points: MeasurementWorldPoint[]): string => {
    if (kind === 'distance' && points.length >= 2) {
      return `${calculateDistanceMm(points[0], points[1]).toFixed(1)} mm`;
    }
    if (kind === 'angle' && points.length >= 3) {
      return `${calculateAngleDeg(points[0], points[1], points[2]).toFixed(1)} deg`;
    }
    if (kind === 'area' && points.length >= 3) {
      return `${calculatePolygonAreaMm2(points).toFixed(1)} mm2`;
    }
    if (kind === 'hu' && points.length >= 1 && activeSeries) {
      let value: number | null | undefined;
      try {
        value = viewport?.getIntensityFromWorld?.(points[0]);
      } catch {
        value = null;
      }
      if (!Number.isFinite(value)) {
        value = sampleNearestVoxelValue(activeSeries.volume, points[0]);
      }
      return Number.isFinite(value) ? `${Math.round(value as number)} HU` : 'HU n/a';
    }
    return '';
  };

  const commitMeasurement = (kind: MeasurementKind, points: MeasurementWorldPoint[]) => {
    const label = formatMeasurementLabel(kind, points);
    if (!label) return;

    const nextMeasurement = {
      id: `${kind}-${Date.now()}-${measurements.length}`,
      kind,
      points,
      label,
    } satisfies MeasurementAnnotation;
    if (activeSeriesUID) {
      useMeasurementStore.getState().add(activeSeriesUID, viewportId, nextMeasurement);
    }
    setSelectedMeasurementId(nextMeasurement.id);
    setStatusMessage(label);
    logClientDebug('ContourOverlay', `measurement:${kind} viewport=${viewportId} ${label}`);
  };

  const handleMeasurementPointerDown = (
    event: React.PointerEvent<SVGSVGElement>,
    canvasPoint: [number, number]
  ) => {
    const worldPoint = canvasPointToMeasurementWorld(canvasPoint);
    if (!worldPoint) return;

    if (activeTool === 'huProbe') {
      commitMeasurement('hu', [worldPoint]);
      setMeasurementDraftPoints([]);
      return;
    }

    if (activeTool === 'measureDistance') {
      const nextPoints = [...measurementDraftPoints, worldPoint];
      if (nextPoints.length >= 2) {
        commitMeasurement('distance', nextPoints.slice(0, 2));
        setMeasurementDraftPoints([]);
      } else {
        setMeasurementDraftPoints(nextPoints);
        setStatusMessage('Distance: click the second point.');
      }
      return;
    }

    if (activeTool === 'measureAngle') {
      const nextPoints = [...measurementDraftPoints, worldPoint];
      if (nextPoints.length >= 3) {
        commitMeasurement('angle', nextPoints.slice(0, 3));
        setMeasurementDraftPoints([]);
      } else {
        setMeasurementDraftPoints(nextPoints);
        setStatusMessage(`Angle: click point ${nextPoints.length + 1} of 3.`);
      }
      return;
    }

    if (activeTool === 'measureArea') {
      const nextPoints = [...measurementDraftPoints, worldPoint];
      setMeasurementDraftPoints(nextPoints);
      setStatusMessage(`${nextPoints.length} area vertices. Enter or double-click closes.`);
      if (event.detail >= 2 && nextPoints.length >= 3) {
        commitMeasurement('area', nextPoints);
        setMeasurementDraftPoints([]);
      }
    }
  };

  const getActiveContourPoints = (): WorldPoint[] => {
    if (!activeContourOnSlice) return [];

    const contourPoints: WorldPoint[] = [];
    for (let index = 0; index < activeContourOnSlice.points.length; index += 3) {
      contourPoints.push([
        activeContourOnSlice.points[index],
        activeContourOnSlice.points[index + 1],
        activeContourOnSlice.points[index + 2],
      ]);
    }
    return contourPoints;
  };

  const commitEditedContour = (message: string) => {
    if (!activeStructureSet || !activeStructure || !activeSeries || !currentFrame || editPointsRef.current.length < 3) {
      setStatusMessage('Edited contour needs at least 3 points.');
      return;
    }

    if (!activeContourOnSlice) {
      setStatusMessage('No active contour on this slice to edit.');
      return;
    }
    const saved = ContourEngine.replaceContour(activeStructureSet.id, activeStructure.id, activeContourOnSlice, {
      points: flattenWorldPoints(editPointsRef.current),
      slicePosition: activeContourOnSlice.slicePosition,
      sopInstanceUID: activeContourOnSlice.referencedSOPInstanceUID,
    });
    if (!saved) {
      setStatusMessage('Unlock the selected structure before editing contours.');
      return;
    }
    StructureSetManager.refreshVolume(
      activeStructureSet.id,
      activeStructure.id,
      activeSeries.volume.spacing[2] || 1
    );
    setStatusMessage(message);
  };

  const handleEditPointerDown = (event: React.PointerEvent<SVGSVGElement>, canvasPoint: [number, number]) => {
    if (!activeContourOnSlice) {
      setStatusMessage('No active contour on this slice to edit.');
      return;
    }

    const nearestPoint = findNearestEditablePoint(canvasPoint);
    const contourPoints = getActiveContourPoints();

    if (event.shiftKey && nearestPoint) {
      if (contourPoints.length <= 3) {
        setStatusMessage('Contour needs at least 3 vertices.');
        return;
      }
      editPointsRef.current = contourPoints.filter((_, index) => index !== nearestPoint.index);
      commitEditedContour(`Deleted vertex ${nearestPoint.index + 1}.`);
      return;
    }

    const worldPoint = canvasPointToWorld(canvasPoint);
    if (!worldPoint) return;

    if (nearestPoint) {
      editingPointIndexRef.current = nearestPoint.index;
      editPointsRef.current = contourPoints;
      drawingRef.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      setStatusMessage(`Editing vertex ${nearestPoint.index + 1}. Release to save.`);
      return;
    }

    const insertIndex = event.detail >= 2 ? findNearestEditableSegment(canvasPoint) : null;
    if (insertIndex !== null) {
      editPointsRef.current = [
        ...contourPoints.slice(0, insertIndex),
        worldPoint,
        ...contourPoints.slice(insertIndex),
      ];
      commitEditedContour(`Inserted vertex ${insertIndex + 1}.`);
      return;
    }

    setStatusMessage('Drag a vertex, double-click an edge to insert, or Shift-click a vertex to delete.');
  };

  const handleDoubleClick = (event: React.MouseEvent<SVGSVGElement>) => {
    if (activeTool === 'measureArea' && measurementDraftPoints.length >= 3) {
      event.preventDefault();
      event.stopPropagation();
      commitMeasurement('area', measurementDraftPoints);
      setMeasurementDraftPoints([]);
      return;
    }

    if (planeEdit.active) {
      if (planeEdit.onEdgeDoubleClick(event, getCanvasPointFromClient)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }

    if (!isDrawable || activeTool !== 'edit' || !activeContourOnSlice) return;

    event.preventDefault();
    event.stopPropagation();

    const canvasPoint = getCanvasPointFromClient(event.clientX, event.clientY);
    if (!canvasPoint) return;

    const worldPoint = canvasPointToWorld(canvasPoint);
    const insertIndex = findNearestEditableSegment(canvasPoint, 18);
    const contourPoints = getActiveContourPoints();
    if (!worldPoint || insertIndex === null || contourPoints.length < 3) {
      setStatusMessage('Double-click closer to a contour edge to insert a vertex.');
      return;
    }

    editPointsRef.current = [
      ...contourPoints.slice(0, insertIndex),
      worldPoint,
      ...contourPoints.slice(insertIndex),
    ];
    commitEditedContour(`Inserted vertex ${insertIndex + 1}.`);
  };

  const selectStructureAt = (canvasPoint: [number, number]) => {
    if (!viewport || !activeStructureSet) return;

    const candidates: PickCandidate[] = activeStructureSet.structures
      .filter((structure) => structure.isVisible ?? true)
      .map((structure) => ({
        structureId: structure.id,
        rings: structure.contours
          .filter((contour) =>
            isContourOnFrame(contour, currentFrame?.sopInstanceUID, currentSlicePosition, sliceTolerance)
          )
          .flatMap((contour) => {
            const ring: [number, number][] = [];
            try {
              for (let i = 0; i + 2 < contour.points.length; i += 3) {
                const [x, y] = viewport.worldToCanvas([contour.points[i], contour.points[i + 1], contour.points[i + 2]]);
                ring.push([x + canvasMetrics.offsetX, y + canvasMetrics.offsetY]);
              }
            } catch {
              return [];
            }
            return [ring];
          }),
      }));

    const pickedId = pickStructureAtPoint(candidates, [
      canvasPoint[0] + canvasMetrics.offsetX,
      canvasPoint[1] + canvasMetrics.offsetY,
    ]);
    useStructureStore.getState().setActiveStructure(pickedId);
  };

  const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (isSelectTool) {
      if (event.button > 0) return;
      const canvasPoint = getCanvasPoint(event);
      if (canvasPoint) selectStructureAt(canvasPoint);
      return;
    }

    if (isMeasurementTool) {
      if (!canMeasure) {
        setStatusMessage('Load a series to measure.');
        return;
      }
      const canvasPoint = getCanvasPoint(event);
      if (!canvasPoint) return;
      handleMeasurementPointerDown(event, canvasPoint);
      return;
    }

    if (planeEdit.active) {
      planeEdit.onPointerDown(event);
      return;
    }

    if (!isDrawable) {
      logClientDebug('ContourOverlay', `pointerdown:blocked viewport=${viewportId}`);
      return;
    }

    const canvasPoint = getCanvasPoint(event);
    if (!canvasPoint) return;

    logClientDebug(
      'ContourOverlay',
      `pointerdown:start viewport=${viewportId} tool=${activeTool} x=${canvasPoint[0].toFixed(1)} y=${canvasPoint[1].toFixed(1)}`
    );

    if (activeTool === 'edit') {
      handleEditPointerDown(event, canvasPoint);
      return;
    }

    if (axialStroke.onPointerDown(event, canvasPoint)) return;

    if (activeTool === 'polygon') {
      if (draftPointsRef.current.length >= 3 && event.detail >= 2) {
        finishDrawing(canvasPoint, event.shiftKey);
        return;
      }
      appendPoint(canvasPoint);
      setStatusMessage(`${draftPointsRef.current.length} polygon vertices. Enter or double-click saves.`);
      return;
    }

    drawingRef.current = true;
    lastCanvasPointRef.current = canvasPoint;
    draftPointsRef.current = [];
    setDraftPoints([]);
    setStatusMessage('Drawing contour... Release to save. Esc cancels.');
    appendPoint(canvasPoint);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (planeEdit.active) {
      planeEdit.onPointerMove(event);
      return;
    }
    if (activeTool === 'brush' || activeTool === 'eraser') {
      const hoverPoint = getCanvasPoint(event);
      if (hoverPoint) axialStroke.onPointerMove(hoverPoint);
      return;
    }
    if (!drawingRef.current || !isDrawable) return;

    const canvasPoint = getCanvasPoint(event);
    if (!canvasPoint) return;

    if (activeTool === 'edit') {
      const editIndex = editingPointIndexRef.current;
      const worldPoint = canvasPointToWorld(canvasPoint);
      if (editIndex === null || !worldPoint) return;
      editPointsRef.current = editPointsRef.current.map((point, index) =>
        index === editIndex ? worldPoint : point
      );
      setDraftPoints(editPointsRef.current);
      return;
    }

    const lastPoint = lastCanvasPointRef.current;
    if (!lastPoint) return;

    const dx = canvasPoint[0] - lastPoint[0];
    const dy = canvasPoint[1] - lastPoint[1];
    if (dx * dx + dy * dy < 1) return;

    appendInterpolatedPoints(lastPoint, canvasPoint);
    lastCanvasPointRef.current = canvasPoint;
  };

  // A region added to, or removed from, the axial slice shown, as one undoable step (SRS-008, SRS-058).
  const commitSliceRegion = (
    region: Parameters<typeof applySliceEdit>[3],
    operation: SliceOperation,
    label: string
  ) => {
    if (!activeStructureSet || !activeStructure || !activeSeries || !currentFrame) return;
    const next = applySliceEdit(
      activeStructure.contours,
      { slicePosition: currentSlicePosition, sopInstanceUID: currentFrame.sopInstanceUID },
      activeSeries.volume,
      region,
      operation
    );
    if (!next) {
      clearDraft('Nothing changed on this slice.');
      return;
    }
    if (!ContourEngine.replaceContours(activeStructureSet.id, activeStructure.id, next, `${label} at z=${currentSlicePosition.toFixed(1)}`)) {
      clearDraft('Unlock the selected structure before editing contours.');
      return;
    }
    StructureSetManager.refreshVolume(activeStructureSet.id, activeStructure.id, activeSeries.volume.spacing[2] || 1);
    clearDraft(`${label} ${activeStructure.name}.`);
  };

  const finishDrawing = (canvasPoint?: [number, number], subtract = false) => {
    if (activeTool === 'edit') {
      drawingRef.current = false;
      lastCanvasPointRef.current = null;
      const editedIndex = editingPointIndexRef.current;
      editingPointIndexRef.current = null;
      setDraftPoints([]);
      if (editedIndex !== null) {
        commitEditedContour(`Moved vertex ${editedIndex + 1}.`);
      }
      return;
    }

    drawingRef.current = false;
    lastCanvasPointRef.current = null;

    if (canvasPoint) {
      appendPoint(canvasPoint);
    }

    if (
      !activeStructureSet ||
      !activeStructure ||
      !activeSeries ||
      !currentFrame ||
      draftPointsRef.current.length < 3
    ) {
      logClientDebug('ContourOverlay', `pointerup:discard viewport=${viewportId}`);
      clearDraft('Contour too short. Drag a larger closed shape.');
      return;
    }

    logClientDebug(
      'ContourOverlay',
      `pointerup:commit viewport=${viewportId} points=${draftPointsRef.current.length} slice=${currentSlicePosition.toFixed(2)}`
    );
    // Merged with the contours it touches (or removed from them with Shift); stored as drawn otherwise.
    const drawn = draftPointsRef.current.map((point) => [point[0], point[1], currentSlicePosition] as WorldPoint);
    if (subtract || outlineTouchesSlice(activeStructure.contours, activeSeries.volume, currentSlicePosition, drawn)) {
      commitSliceRegion({ kind: 'outline', points: drawn }, subtract ? 'subtract' : 'add', subtract ? 'Removed shape from' : 'Added shape to');
      return;
    }
    const saved = ContourEngine.addContour(activeStructureSet.id, activeStructure.id, {
      points: flattenWorldPoints(draftPointsRef.current),
      slicePosition: currentSlicePosition,
      sopInstanceUID: currentFrame.sopInstanceUID,
    });
    if (!saved) {
      clearDraft('Unlock the selected structure before saving contours.');
      return;
    }
    StructureSetManager.refreshVolume(
      activeStructureSet.id,
      activeStructure.id,
      activeSeries.volume.spacing[2] || 1
    );
    clearDraft(`Saved contour on ${activeStructure.name}.`);
  };

  const handlePointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    if (planeEdit.active) {
      planeEdit.onPointerUp(event);
      return;
    }
    if (axialStroke.onPointerUp()) return;
    if (!drawingRef.current) return;
    const canvasPoint = getCanvasPoint(event);
    event.currentTarget.releasePointerCapture(event.pointerId);
    finishDrawing(canvasPoint ?? undefined, event.shiftKey);
  };

  const handlePointerCancel = () => {
    if (planeEdit.active) planeEdit.cancel();
    axialStroke.cancel();
    clearDraft('Contour cancelled.');
  };

  return (
    <svg
      ref={svgRef}
      className="absolute inset-0 z-10"
      width={canvasMetrics.viewportWidth || undefined}
      height={canvasMetrics.viewportHeight || undefined}
      viewBox={
        canvasMetrics.viewportWidth > 0 && canvasMetrics.viewportHeight > 0
          ? `0 0 ${canvasMetrics.viewportWidth} ${canvasMetrics.viewportHeight}`
          : undefined
      }
      preserveAspectRatio="none"
      style={{
        pointerEvents: isContourEditTool || isMeasurementTool || isSelectTool ? 'auto' : 'none',
        touchAction: 'none',
        cursor: isContourEditTool
          ? (activeTool === 'brush' || activeTool === 'eraser' ? (axialStroke.circle || planeEdit.brushCircle ? 'none' : 'cell') : 'crosshair')
          : (isMeasurementTool && !!activeSeries ? 'crosshair' : undefined),
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onPointerLeave={() => {
        planeEdit.clearHover();
        axialStroke.clearHover();
      }}
      onDoubleClick={handleDoubleClick}
    >
      {renderableContours.map((contour, index) => (
        <path
          key={`${index}-${contour.path}`}
          d={contour.path}
          fill="none"
          stroke={contour.color}
          strokeWidth={contour.strokeWidth}
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
        />
      ))}

      {draftPath && (
        <path
          d={draftPath}
          fill="none"
          stroke={activeStructure ? `rgb(${activeStructure.color.join(', ')})` : '#3b82f6'}
          strokeWidth={2}
          strokeDasharray="4 2"
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
        />
      )}

      {planeEdit.draftPath && (
        <path
          d={planeEdit.draftPath}
          fill="none"
          stroke={activeStructure ? `rgb(${activeStructure.color.join(', ')})` : '#3b82f6'}
          strokeWidth={2}
          strokeDasharray="4 2"
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
        />
      )}

      <BrushStrokeLayer
        preview={axialStroke.preview}
        circle={axialStroke.circle}
        color={activeStructure ? `rgb(${activeStructure.color.join(', ')})` : '#3b82f6'}
      />

      <BrushStrokeLayer
        preview={planeEdit.strokePreview}
        circle={planeEdit.brushCircle}
        color={activeStructure ? `rgb(${activeStructure.color.join(', ')})` : '#3b82f6'}
      />

      {planeEdit.handles.map((handle) => (
        <circle
          key={`plane-edit-${handle.key}`}
          data-testid="plane-edit-handle"
          cx={handle.canvas[0]}
          cy={handle.canvas[1]}
          r="4"
          fill={activeStructure ? `rgb(${activeStructure.color.join(', ')})` : '#3b82f6'}
          stroke="#000"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      ))}

      {orientation === 'AXIAL' && activeTool === 'edit' && editablePoints.map((point) => (
        <circle
          key={`edit-point-${point.index}-${point.canvas[0]}-${point.canvas[1]}`}
          cx={point.canvas[0] + canvasMetrics.offsetX}
          cy={point.canvas[1] + canvasMetrics.offsetY}
          r="4"
          fill={activeStructure ? `rgb(${activeStructure.color.join(', ')})` : '#3b82f6'}
          stroke="#000"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      ))}

      {renderableMeasurements.map((measurement) => (
        <g
          key={measurement.id}
          onPointerDown={(event) => {
            event.stopPropagation();
            setSelectedMeasurementId(measurement.id);
            setStatusMessage(`${measurement.label}. Delete removes it.`);
          }}
          className="cursor-pointer"
        >
          {measurement.kind === 'area' && measurement.canvasPoints.length >= 3 ? (
            <polygon
              points={measurement.canvasPoints.map((point) => point.join(',')).join(' ')}
              fill={selectedMeasurementId === measurement.id ? 'rgba(59, 130, 246, 0.12)' : 'rgba(234, 179, 8, 0.08)'}
              stroke={selectedMeasurementId === measurement.id ? '#3b82f6' : '#eab308'}
              strokeWidth={selectedMeasurementId === measurement.id ? '2' : '1.5'}
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
          {measurement.kind !== 'area' && measurement.canvasPoints.length >= 2 ? (
            <polyline
              points={measurement.canvasPoints.map((point) => point.join(',')).join(' ')}
              fill="none"
              stroke={selectedMeasurementId === measurement.id ? '#3b82f6' : '#eab308'}
              strokeWidth={selectedMeasurementId === measurement.id ? '2' : '1.5'}
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
          {measurement.canvasPoints.map((point, index) => (
            <circle
              key={`${measurement.id}-${index}`}
              cx={point[0]}
              cy={point[1]}
              r={selectedMeasurementId === measurement.id ? '3.5' : '2.5'}
              fill={selectedMeasurementId === measurement.id ? '#3b82f6' : '#eab308'}
              stroke="#000"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <text
            x={measurement.canvasPoints.at(-1)![0] + 6}
            y={measurement.canvasPoints.at(-1)![1] - 6}
            fill={selectedMeasurementId === measurement.id ? '#60a5fa' : '#eab308'}
            fontSize="11"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            paintOrder="stroke"
            stroke="rgba(0,0,0,0.75)"
            strokeWidth="3"
          >
            {measurement.label}
          </text>
        </g>
      ))}

      {measurementDraftCanvasPoints.length > 0 && (
        <g>
          <polyline
            points={measurementDraftCanvasPoints.map((point) => point.join(',')).join(' ')}
            fill="none"
            stroke="#eab308"
            strokeWidth="1.5"
            strokeDasharray="4 2"
            vectorEffect="non-scaling-stroke"
          />
          {measurementDraftCanvasPoints.map((point, index) => (
            <circle
              key={`measurement-draft-${index}`}
              cx={point[0]}
              cy={point[1]}
              r="2.5"
              fill="#eab308"
              stroke="#000"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </g>
      )}

      {(isContourEditTool || isMeasurementTool) && statusMessage && (
        <g>
          <rect
            x="8"
            y="8"
            width={Math.max(180, statusMessage.length * 6.5)}
            height="22"
            rx="4"
            fill="rgba(0, 0, 0, 0.72)"
          />
          <text
            x="16"
            y="22"
            fill="#e5e5e5"
            fontSize="11"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            {statusMessage}
          </text>
        </g>
      )}
    </svg>
  );
}
