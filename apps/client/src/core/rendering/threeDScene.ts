// Register vtk.js surface-rendering profile so the render pipeline's pass
// classes are wired up. Without this, Vite tree-shakes the side-effect
// registration in production builds and `interactor.initialize()` fails
// with "Cannot read properties of undefined (reading 'traverse')" the
// first time a render pass is traversed.
import '@kitware/vtk.js/Rendering/Profiles/Geometry';
import vtkActor from '@kitware/vtk.js/Rendering/Core/Actor';
import vtkDataArray from '@kitware/vtk.js/Common/Core/DataArray';
import vtkImageData from '@kitware/vtk.js/Common/DataModel/ImageData';
import vtkInteractorStyleTrackballCamera from '@kitware/vtk.js/Interaction/Style/InteractorStyleTrackballCamera';
import vtkMapper from '@kitware/vtk.js/Rendering/Core/Mapper';
import vtkPoints from '@kitware/vtk.js/Common/Core/Points';
import vtkPolyData from '@kitware/vtk.js/Common/DataModel/PolyData';
import vtkOpenGLRenderWindow from '@kitware/vtk.js/Rendering/OpenGL/RenderWindow';
import vtkRenderWindow from '@kitware/vtk.js/Rendering/Core/RenderWindow';
import vtkRenderWindowInteractor from '@kitware/vtk.js/Rendering/Core/RenderWindowInteractor';
import vtkRenderer from '@kitware/vtk.js/Rendering/Core/Renderer';
import { logClientDebug } from '../debug/clientDebugLog';
// vtk.js ships this module without a public .d.ts in the version we use.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-expect-error
import vtkImageMarchingCubes from '@kitware/vtk.js/Filters/General/ImageMarchingCubes';
import type { DoseGrid, Structure, Volume } from '@contourlab/shared-types';
import { isVec3, type ViewportCamera } from './orientationMarkers';
import { isodoseSurface } from './threeDDose';
import { smoothSurface } from './smoothSurface';
import { viewDirectionCamera, type ViewDirection } from './viewDirections';
import {
  buildStructureMaskVolume,
  withEmptyBorder,
  chooseStructureMaskStride,
  deriveStrideVolume,
  downsampleVolume,
  hasLoadedVoxels,
  hasRenderableContours,
} from './threeDGeometry';

export interface ThreeDStructureLayer {
  structure: Structure;
  opacity?: number;
}

export interface ThreeDSceneSnapshot {
  volume: Volume | null;
  structures: ThreeDStructureLayer[];
}

/** Which surface of the CT is drawn as context. */
export type CTSurface = 'off' | 'skin' | 'bone';

export interface IsodoseLayer {
  grid: DoseGrid;
  levelGy: number;
  colour: [number, number, number];
}

type Vec3 = [number, number, number];

export interface ThreeDScene {
  renderSnapshot: (
    snapshot: ThreeDSceneSnapshot,
    options?: { signal?: AbortSignal }
  ) => Promise<{ structureCount: number; ctReady: boolean; cancelled?: boolean }>;
  resize: () => void;
  resetCamera: () => void;
  setViewDirection: (direction: ViewDirection) => void;
  rotateCamera: (azimuthDelta: number, elevationDelta?: number) => void;
  /** The camera's up and plane-normal directions in patient (LPS) coordinates, or null if unreadable. */
  getCamera: () => ViewportCamera | null;
  /** Calls the listener whenever the camera changes; returns the function that stops it. */
  onCameraChange: (listener: () => void) => () => void;
  setCTSurface: (surface: CTSurface) => void;
  /** Draws the surface of one dose level, or none; returns whether there is a surface to see. */
  setIsodose: (layer: IsodoseLayer | null) => boolean;
  /** Where the part of a segment in front of the viewer is on the screen, in CSS pixels, or null. */
  projectSegment: (from: Vec3, to: Vec3) => [[number, number], [number, number]] | null;
  destroy: () => void;
}

// Yield to the browser between heavy work units so paints, input events, and
// 2D viewport rendering can interleave with the synchronous vtk.js work.
// requestIdleCallback is the right primitive — it specifically targets idle
// time after rendering. Falls back to setTimeout(0) for browsers that don't
// expose it (older Safari).
function yieldToMainThread(): Promise<void> {
  return new Promise<void>((resolve) => {
    const ric = typeof window !== 'undefined' ? window.requestIdleCallback : undefined;
    if (typeof ric === 'function') {
      ric(() => resolve(), { timeout: 50 });
    } else {
      setTimeout(resolve, 0);
    }
  });
}

export class GpuUnavailableError extends Error {
  constructor(public readonly reason: string, public readonly rendererName?: string) {
    super(reason);
    this.name = 'GpuUnavailableError';
  }
}

export class ThreeDInitError extends Error {
  constructor(public readonly step: string, cause: unknown) {
    super(`init step "${step}" failed: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'ThreeDInitError';
    if (cause instanceof Error) {
      this.stack = cause.stack;
    }
  }
}

export class GpuContextLostError extends Error {
  constructor() {
    super('WebGL context lost');
    this.name = 'GpuContextLostError';
  }
}

const SOFTWARE_RENDERER_PATTERN = /SwiftShader|llvmpipe|software|Microsoft Basic Render/i;

interface GpuProbe {
  rendererName: string;
  isSoftware: boolean;
}

function probeGpu(): GpuProbe {
  const probeCanvas = document.createElement('canvas');
  const gl = probeCanvas.getContext('webgl2') as WebGL2RenderingContext | null;
  if (!gl) {
    throw new GpuUnavailableError('WebGL2 not supported by this browser');
  }
  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const rendererName = debugInfo
    ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) ?? 'unknown')
    : 'renderer-info-blocked';
  // Software rendering is logged (so the deployed workstation can surface it)
  // but not blocked — the existing e2e suite runs on Chromium SwiftShader and
  // legitimately needs the scene to render. The scene's other catch paths
  // surface freezes / errors specifically when they occur.
  return { rendererName, isSoftware: SOFTWARE_RENDERER_PATTERN.test(rendererName) };
}

function tryInitStep<T>(step: string, fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    throw new ThreeDInitError(step, error);
  }
}

/** The scene is first seen, and reset to be seen, from the front with the head at the top. */
const DEFAULT_DIRECTION: ViewDirection = 'A';

let nextSceneId = 1;
interface ScenePropHandle {
  actor: ReturnType<typeof vtkActor.newInstance>;
  dispose: () => void;
}

interface CachedPropHandle extends ScenePropHandle {
  key: string;
}

export function createThreeDScene(container: HTMLDivElement): ThreeDScene {
  const sceneId = nextSceneId++;
  const pushDebug = (message: string) => {
    logClientDebug('ThreeDScene', `scene=${sceneId} ${message}`);
  };

  const { rendererName, isSoftware } = probeGpu();
  pushDebug(`gpu renderer="${rendererName}" software=${isSoftware}`);

  const renderer = tryInitStep('renderer.newInstance', () =>
    vtkRenderer.newInstance({ background: [0.01, 0.01, 0.01] })
  );
  const renderWindow = tryInitStep('renderWindow.newInstance', () => vtkRenderWindow.newInstance());
  const openGLRenderWindow = tryInitStep('openGLRenderWindow.newInstance', () =>
    vtkOpenGLRenderWindow.newInstance()
  );
  const interactor = tryInitStep('interactor.newInstance', () => vtkRenderWindowInteractor.newInstance());
  const interactorStyle = tryInitStep('interactorStyle.newInstance', () =>
    vtkInteractorStyleTrackballCamera.newInstance()
  );

  tryInitStep('setContainer', () => openGLRenderWindow.setContainer(container));

  // Listen for WebGL context loss after vtk.js attaches its canvas. The canvas
  // is appended to `container` by setContainer().
  const canvas = container.querySelector('canvas');
  if (canvas) {
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      pushDebug('webglcontextlost');
      // The next render will throw; consumers see GpuContextLostError via the
      // ResizeObserver / renderSnapshot catch paths.
    }, { once: false });
  }

  tryInitStep('addRenderer', () => renderWindow.addRenderer(renderer));
  tryInitStep('addView', () => renderWindow.addView(openGLRenderWindow));
  tryInitStep('interactor.setView', () => interactor.setView(openGLRenderWindow));
  tryInitStep('interactor.initialize', () => interactor.initialize());
  tryInitStep('interactor.bindEvents', () => interactor.bindEvents(container));
  tryInitStep('interactor.setInteractorStyle', () => interactor.setInteractorStyle(interactorStyle));
  tryInitStep('camera.setParallelProjection', () => renderer.getActiveCamera().setParallelProjection(false));
  tryInitStep('setSizeFromContainer', () => setSizeFromContainer(container, openGLRenderWindow));
  pushDebug('create');
  let mountedProps: ScenePropHandle[] = [];
  let hasFramedContent = false;
  const cachedStructureProps = new Map<string, CachedPropHandle>();
  const ctProps = new Map<Exclude<CTSurface, 'off'>, ScenePropHandle>();
  let ctVolume: Volume | null = null;
  let ctSurface: CTSurface = 'skin';
  let isodoseProp: ScenePropHandle | null = null;
  const cameraSubscriptions = new Set<{ unsubscribe: () => void }>();

  // renderer.resetCamera() keeps the view direction and only frames the scene.
  const frameFrom = (direction: ViewDirection) => {
    const camera = renderer.getActiveCamera();
    const view = viewDirectionCamera(direction);
    camera.setPosition(...view.position);
    camera.setFocalPoint(...view.focalPoint);
    camera.setViewUp(...view.viewUp);
    renderer.resetCamera();
    hasFramedContent = true;
  };
  const setViewDirection = (direction: ViewDirection) => {
    frameFrom(direction);
    renderWindow.render();
  };

  const clearMountedProps = () => {
    if (mountedProps.length > 0) {
      pushDebug(`clear props=${mountedProps.length}`);
    }
    for (const prop of mountedProps) {
      renderer.removeActor(prop.actor);
    }
    mountedProps = [];
  };

  const clearCT = () => {
    for (const prop of ctProps.values()) {
      renderer.removeActor(prop.actor);
      prop.dispose();
    }
    ctProps.clear();
    ctVolume = null;
  };

  // The skin is built with the series; the bone only when it is first asked for.
  const showCT = () => {
    if (ctVolume && ctSurface !== 'off' && !ctProps.has(ctSurface)) {
      const handle = createCTActor(ctVolume, ctSurface, pushDebug);
      if (handle) {
        ctProps.set(ctSurface, handle);
        renderer.addActor(handle.actor);
      }
    }
    for (const [surface, prop] of ctProps) prop.actor.setVisibility(surface === ctSurface);
  };

  const clearIsodose = () => {
    if (!isodoseProp) return;
    renderer.removeActor(isodoseProp.actor);
    isodoseProp.dispose();
    isodoseProp = null;
  };

  const disposeCachedProp = (prop: CachedPropHandle | null) => {
    if (!prop) return;
    renderer.removeActor(prop.actor);
    prop.dispose();
  };

  return {
    async renderSnapshot(snapshot, options) {
      const signal = options?.signal;
      const startedAt = performance.now();
      const isAborted = () => signal?.aborted === true;

      clearMountedProps();
      pushDebug(
        `snapshot volume=${snapshot.volume?.seriesUID ?? 'none'} structures=${snapshot.structures.length}`
      );

      // CT context rendering. After it lands we yield so the 2D viewports
      // (which already started rendering on this same patient load) get a
      // chance to commit their first frame before we move on to the
      // marching-cubes work for each structure.
      let ctReady = false;
      if (snapshot.volume) {
        if (ctVolume?.seriesUID !== snapshot.volume.seriesUID) {
          clearCT();
          if (hasLoadedVoxels(snapshot.volume)) ctVolume = snapshot.volume;
        }
        showCT();
        ctReady = ctVolume !== null && (ctSurface === 'off' || ctProps.has(ctSurface));
      } else {
        clearCT();
      }

      await yieldToMainThread();
      if (isAborted()) {
        pushDebug('snapshot cancelled after CT actor');
        return { structureCount: 0, ctReady, cancelled: true };
      }

      let structureCount = 0;
      const activeStructureKeys = new Set<string>();
      for (const layer of snapshot.structures) {
        const structureKey = buildStructureCacheKey(layer.structure, snapshot.volume, layer.opacity ?? 0.72);
        activeStructureKeys.add(structureKey);
        let structureProp = cachedStructureProps.get(structureKey) ?? null;
        if (!structureProp) {
          pushDebug(`structure cache miss id=${layer.structure.id}`);
          structureProp = createStructureActor(
            layer.structure,
            snapshot.volume,
            layer.opacity ?? 0.72,
            pushDebug,
            structureKey
          );
          if (structureProp) {
            cachedStructureProps.set(structureKey, structureProp);
          }
        } else {
          pushDebug(`structure cache hit id=${layer.structure.id}`);
        }
        if (structureProp) {
          renderer.addActor(structureProp.actor);
          mountedProps.push(structureProp);
          structureCount += 1;
        }

        // Yield between structures so input + 2D-viewport paint events can
        // interleave with the synchronous mask + marching-cubes work.
        await yieldToMainThread();
        if (isAborted()) {
          pushDebug(`snapshot cancelled after structure ${structureCount}`);
          // Don't bail entirely — rendering whatever we have is better than a
          // blank scene. Caller decides whether to swap to a follow-up snapshot.
          break;
        }
      }

      for (const [key, prop] of cachedStructureProps.entries()) {
        if (activeStructureKeys.has(key)) continue;
        disposeCachedProp(prop);
        cachedStructureProps.delete(key);
      }

      // Last yield + abort check before the synchronous renderWindow.render().
      // The render itself can't be aborted (vtk.js draws into the WebGL context
      // synchronously) — but if we already know the snapshot is stale we skip
      // the GPU work and let the next snapshot's clearMountedProps drain the
      // actors we just added. The next-snapshot path is the safety net for
      // overlapping renders; this final check is the cheap escape hatch.
      await yieldToMainThread();
      if (isAborted()) {
        pushDebug('snapshot cancelled before final render');
        return { structureCount, ctReady, cancelled: true };
      }

      // An image without a surface in it has an actor but no extent: there is nothing to frame yet.
      const [xMin, xMax] = renderer.computeVisiblePropBounds();
      const hasSceneContent = (structureCount > 0 || ctProps.size > 0) && xMin <= xMax;
      if (hasSceneContent && !hasFramedContent) {
        frameFrom(DEFAULT_DIRECTION);
        pushDebug('camera reset for initial framing');
      }
      hasFramedContent = hasSceneContent;
      renderWindow.render();
      const elapsedMs = Math.round(performance.now() - startedAt);
      pushDebug(
        `render ms=${elapsedMs} structureCount=${structureCount} mountedProps=${mountedProps.length} cached_structures=${cachedStructureProps.size}`
      );
      return { structureCount, ctReady, cancelled: isAborted() };
    },
    resize() {
      setSizeFromContainer(container, openGLRenderWindow);
      // Only re-render if there is content to display; avoids a wasted GPU draw on empty init.
      if (hasFramedContent) {
        renderWindow.render();
      }
    },
    resetCamera() {
      setViewDirection(DEFAULT_DIRECTION);
      pushDebug('camera reset manual');
    },
    setViewDirection(direction) {
      setViewDirection(direction);
      pushDebug(`camera view direction=${direction}`);
    },
    rotateCamera(azimuthDelta, elevationDelta = 0) {
      const camera = renderer.getActiveCamera();
      if (azimuthDelta !== 0) {
        camera.azimuth(azimuthDelta);
      }
      if (elevationDelta !== 0) {
        camera.elevation(elevationDelta);
        camera.orthogonalizeViewUp();
      }
      renderer.resetCameraClippingRange();
      pushDebug(`camera rotate azimuth=${azimuthDelta} elevation=${elevationDelta}`);
      renderWindow.render();
    },
    getCamera() {
      const camera = renderer.getActiveCamera();
      const viewUp: unknown = camera.getViewUp();
      const viewPlaneNormal: unknown = camera.getViewPlaneNormal();
      return isVec3(viewUp) && isVec3(viewPlaneNormal) ? { viewUp, viewPlaneNormal } : null;
    },
    onCameraChange(listener) {
      const subscription = renderer.getActiveCamera().onModified(listener);
      cameraSubscriptions.add(subscription);
      return () => {
        subscription.unsubscribe();
        cameraSubscriptions.delete(subscription);
      };
    },
    setCTSurface(surface) {
      ctSurface = surface;
      if (!ctVolume) return;
      showCT();
      renderer.resetCameraClippingRange();
      renderWindow.render();
      pushDebug(`ct surface=${surface}`);
    },
    setIsodose(layer) {
      const hadSurface = isodoseProp !== null;
      clearIsodose();
      if (layer) isodoseProp = createIsodoseActor(layer, pushDebug);
      if (isodoseProp) renderer.addActor(isodoseProp.actor);
      if (hadSurface || isodoseProp) {
        renderer.resetCameraClippingRange();
        renderWindow.render();
      }
      return isodoseProp !== null;
    },
    projectSegment(from, to) {
      const camera = renderer.getActiveCamera();
      const position = camera.getPosition();
      const forward = camera.getDirectionOfProjection();
      const depth = (p: Vec3) => (p[0] - position[0]) * forward[0] + (p[1] - position[1]) * forward[1] + (p[2] - position[2]) * forward[2];
      const clipped = clipInFront(from, to, depth(from), depth(to));
      if (!clipped) return null;
      const { height } = container.getBoundingClientRect();
      const [a, b] = clipped.map((p): [number, number] => {
        const [x, y] = openGLRenderWindow.worldToDisplay(p[0], p[1], p[2], renderer);
        return [x, Math.floor(height) - y];
      });
      return [a, b];
    },
    destroy() {
      for (const subscription of cameraSubscriptions) subscription.unsubscribe();
      cameraSubscriptions.clear();
      clearMountedProps();
      for (const prop of cachedStructureProps.values()) {
        disposeCachedProp(prop);
      }
      cachedStructureProps.clear();
      clearCT();
      clearIsodose();
      interactor.unbindEvents();
      renderWindow.removeView(openGLRenderWindow);
      openGLRenderWindow.delete();
      renderer.delete();
      renderWindow.delete();
      interactor.delete();
      interactorStyle.delete();
      pushDebug('destroy');
    },
  };
}

/** Closest a drawn point may be to the camera, mm; behind it a projection would come out mirrored. */
const NEAREST_MM = 1;

/** The part of a segment in front of the camera, from the depths of its ends; null when it has none. */
export function clipInFront(from: Vec3, to: Vec3, fromDepth: number, toDepth: number): [Vec3, Vec3] | null {
  if (fromDepth < NEAREST_MM && toDepth < NEAREST_MM) return null;
  const at = (t: number): Vec3 => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t];
  const crossing = (NEAREST_MM - fromDepth) / (toDepth - fromDepth);
  return [fromDepth < NEAREST_MM ? at(crossing) : from, toDepth < NEAREST_MM ? at(crossing) : to];
}

function createIsodoseActor(layer: IsodoseLayer, pushDebug: (msg: string) => void): ScenePropHandle | null {
  const startedAt = performance.now();
  const mesh = isodoseSurface(layer.grid, layer.levelGy);
  if (!mesh) return null;
  const points = vtkPoints.newInstance();
  points.setData(mesh.points, 3);
  const polyData = vtkPolyData.newInstance();
  polyData.setPoints(points);
  polyData.getPolys().setData(mesh.polys);
  polyData.getPointData().setNormals(vtkDataArray.newInstance({ name: 'Normals', values: mesh.normals, numberOfComponents: 3 }));
  const mapper = vtkMapper.newInstance();
  mapper.setInputData(polyData);
  const actor = vtkActor.newInstance();
  actor.setMapper(mapper);
  actor.getProperty().setColor(layer.colour[0] / 255, layer.colour[1] / 255, layer.colour[2] / 255);
  actor.getProperty().setOpacity(0.35);
  actor.getProperty().setInterpolationToPhong();
  pushDebug(`isodose ms=${Math.round(performance.now() - startedAt)} level=${layer.levelGy.toFixed(2)} triangles=${mesh.polys.length / 4}`);
  return {
    actor,
    dispose: () => {
      actor.delete();
      mapper.delete();
      polyData.delete();
    },
  };
}

function buildStructureCacheKey(
  structure: Structure,
  volume: Volume | null,
  opacity: number
): string {
  const contourSig = structure.contours
    .map((c) => `${c.slicePosition}:${c.points.length}`)
    .join(',');
  return [
    volume?.seriesUID ?? 'no-volume',
    structure.id,
    opacity.toFixed(2),
    structure.color.join(','),
    contourSig,
  ].join('::');
}

// Encode the per-axis direction sign into the spacing we hand to vtk.js.
//
// vtk.js's vtkImageMarchingCubes ignores the imageData's direction matrix and
// computes voxel positions as `origin[a] + index * spacing[a]` (see
// Filters/General/ImageMarchingCubes.js getVoxelPoints). For a flipped axial
// CT (HFP diag(-1, -1, 1), FFS diag(-1, 1, -1), FFP diag(1, -1, -1)) that places every voxel on the wrong
// side of the volume origin, and the per-actor flip-axis differs between the
// CT image (volume.origin) and each structure mask (each its own mask.origin),
// so each structure ends up with a different offset relative to the CT.
//
// For axis-aligned (diagonal) direction matrices we can fold the per-axis
// sign into the spacing and pass identity direction to vtk.js. Then
// `origin + index * signedSpacing` matches `origin + direction · diag(spacing)
// · index` exactly. Non-diagonal (oblique) volumes still need a transform-
// based fix; this codepath assumes axial CTs which is what the rest of the
// rendering pipeline expects.
// Off-diagonal magnitude above which the volume's direction is treated as
// oblique enough to fall outside the axis-aligned contract. Voxel sizes are
// typically ~1 mm; an off-diagonal of 1e-3 corresponds to a ~0.06° basis
// rotation, well below clinical-relevance.
const OBLIQUE_DIRECTION_EPSILON = 1e-3;
let obliqueDirectionWarned = false;

export function getDirectionSignedSpacing(
  spacing: readonly [number, number, number],
  directionCosines: readonly number[]
): [number, number, number] {
  if (directionCosines.length !== 9) return [spacing[0], spacing[1], spacing[2]];
  // Detect oblique direction matrices and warn loudly. The contract here is
  // strictly axis-aligned; tilted-gantry CTs (rare in RT) would silently
  // produce a wrong mesh otherwise. Surface a specific named cause so it
  // ends up in the deployed-workstation debug log alongside the other
  // viewer error messages.
  const offDiagonalMax = Math.max(
    Math.abs(directionCosines[1] ?? 0),
    Math.abs(directionCosines[2] ?? 0),
    Math.abs(directionCosines[3] ?? 0),
    Math.abs(directionCosines[5] ?? 0),
    Math.abs(directionCosines[6] ?? 0),
    Math.abs(directionCosines[7] ?? 0)
  );
  if (offDiagonalMax > OBLIQUE_DIRECTION_EPSILON && !obliqueDirectionWarned) {
    obliqueDirectionWarned = true;
    logClientDebug(
      'ThreeDScene',
      `oblique direction approximated as axis-aligned offDiagMax=${offDiagonalMax.toFixed(4)} ` +
        `direction=[${directionCosines.map((v) => v.toFixed(3)).join(',')}] ` +
        `— 3D meshes will be misregistered until the path is generalised`
    );
    console.warn(
      '[ThreeDScene] Volume direction is non-diagonal (off-diagonal max=%s); ' +
        'getDirectionSignedSpacing approximates as axis-aligned and meshes may misregister.',
      offDiagonalMax.toFixed(4)
    );
  }
  const sx = (directionCosines[0] || 0) >= 0 ? 1 : -1;
  const sy = (directionCosines[4] || 0) >= 0 ? 1 : -1;
  const sz = (directionCosines[8] || 0) >= 0 ? 1 : -1;
  return [sx * spacing[0], sy * spacing[1], sz * spacing[2]];
}

// Identity direction handed to vtkImageData so vtk.js's other code paths (camera
// reset bounds, picking, …) match the signed-spacing geometry we use in
// marching cubes. WARNING: do NOT reuse imageData configured with this constant
// for vtkVolume / vtkImageMapper without first auditing how their bounds and
// VOI handling react to negative spacing — vtkMapper.getBounds() recomputes
// from polydata points so marching-cubes output is fine, but volume-rendering
// paths read renderer-level bounds that derive from imageData.
const IDENTITY_DIRECTION_FLAT = Float64Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1]);

const CT_SURFACES: Record<Exclude<CTSurface, 'off'>, { hu: number; colour: [number, number, number]; opacity: number }> = {
  skin: { hu: -400, colour: [0.85, 0.82, 0.78], opacity: 0.2 },
  bone: { hu: 200, colour: [0.93, 0.89, 0.78], opacity: 0.55 },
};
const SKIN_STRIDE = 4;
/** Bone needs a finer grid than the skin; the stride keeps its marching cubes near this many voxels. */
const BONE_VOXELS = 2_500_000;

function ctStride(surface: Exclude<CTSurface, 'off'>, [x, y, z]: readonly number[]): number {
  return surface === 'skin' ? SKIN_STRIDE : Math.min(SKIN_STRIDE, Math.max(1, Math.ceil(Math.cbrt((x * y * z) / BONE_VOXELS))));
}

function createCTActor(volume: Volume, surface: Exclude<CTSurface, 'off'>, pushDebug: (msg: string) => void): ScenePropHandle | null {
  const startedAt = performance.now();
  if (!hasLoadedVoxels(volume)) {
    pushDebug(`ct actor skip uid=${volume.seriesUID} reason=voxels-not-loaded`);
    return null;
  }
  try {
    const { hu, colour, opacity } = CT_SURFACES[surface];
    const downsampled = downsampleVolume(volume, ctStride(surface, volume.dimensions));
    const signedSpacing = getDirectionSignedSpacing(downsampled.spacing, downsampled.directionCosines);
    const imageData = vtkImageData.newInstance();
    imageData.setDimensions(...downsampled.dimensions);
    imageData.setSpacing(signedSpacing);
    imageData.setOrigin(downsampled.origin);
    imageData.setDirection(IDENTITY_DIRECTION_FLAT as unknown as never);
    imageData.getPointData().setScalars(
      vtkDataArray.newInstance({
        name: 'ct-scalars',
        values: downsampled.pixelData,
        numberOfComponents: 1,
      })
    );
    const marchingCubes = vtkImageMarchingCubes.newInstance({
      contourValue: hu,
      computeNormals: true,
      mergePoints: true,
    });
    marchingCubes.setInputData(imageData);
    const mapper = vtkMapper.newInstance();
    mapper.setInputConnection(marchingCubes.getOutputPort());
    const actor = vtkActor.newInstance();
    actor.setMapper(mapper);
    actor.getProperty().setColor(...colour);
    actor.getProperty().setOpacity(opacity);
    actor.getProperty().setInterpolationToPhong();
    const elapsedMs = Math.round(performance.now() - startedAt);
    pushDebug(`ct actor ms=${elapsedMs} uid=${volume.seriesUID} dims=${downsampled.dimensions.join('x')}`);
    return {
      actor,
      dispose: () => {
        actor.delete();
        mapper.delete();
        marchingCubes.delete();
        imageData.delete();
      },
    };
  } catch (error) {
    pushDebug(`ct actor error ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

function setSizeFromContainer(
  container: HTMLDivElement,
  openGLRenderWindow: ReturnType<typeof vtkOpenGLRenderWindow.newInstance>
) {
  const { width, height } = container.getBoundingClientRect();
  openGLRenderWindow.setSize(Math.max(1, Math.floor(width)), Math.max(1, Math.floor(height)));
}

function createStructureActor(
  structure: Structure,
  volume: Volume | null,
  opacity: number,
  pushDebug: (message: string) => void,
  key: string
): CachedPropHandle | null {
  if (!volume) {
    pushDebug(`structure skip id=${structure.id} reason=no-volume`);
    return null;
  }
  if (!hasRenderableContours(structure)) {
    pushDebug(`structure skip id=${structure.id} reason=no-renderable-contours`);
    return null;
  }
  const startedAt = performance.now();
  // Big external/skin contours produce 8-10 M-voxel masks, which marching-
  // cubes turns into 1-2 M triangles. On integrated GPUs the upload + first
  // render of that mesh dominates the perceived "load patient" delay (≈8 s
  // out of 10). Drop the stride for those — full-resolution stays the
  // default for the small structures (PTV, OARs, lungs).
  const stride = chooseStructureMaskStride(structure, volume);
  const maskGridVolume = stride > 1 ? deriveStrideVolume(volume, stride) : volume;
  const structureMask = buildStructureMaskVolume(structure, maskGridVolume);
  if (!structureMask) {
    pushDebug(`structure skip id=${structure.id} reason=empty-mask`);
    return null;
  }
  const maskVolume = withEmptyBorder(structureMask);
  const maskMs = Math.round(performance.now() - startedAt);
  if (stride > 1) {
    pushDebug(`structure stride id=${structure.id} stride=${stride} mask=${maskVolume.dimensions.join('x')}`);
  }

  const marchingStart = performance.now();
  const signedSpacing = getDirectionSignedSpacing(maskVolume.spacing, maskVolume.directionCosines);
  const imageData = vtkImageData.newInstance();
  imageData.setDimensions(...maskVolume.dimensions);
  imageData.setSpacing(signedSpacing);
  imageData.setOrigin(maskVolume.origin);
  imageData.setDirection(IDENTITY_DIRECTION_FLAT as unknown as never);
  imageData.getPointData().setScalars(
    vtkDataArray.newInstance({
      name: `${structure.id}-mask`,
      values: maskVolume.scalars,
      numberOfComponents: 1,
    })
  );

  const marchingCubes = vtkImageMarchingCubes.newInstance({
    contourValue: 0.5,
    computeNormals: false,
    mergePoints: true,
  });
  marchingCubes.setInputData(imageData);

  const mapper = vtkMapper.newInstance();
  const surface = smoothSurface(marchingCubes.getOutputData());
  mapper.setInputData(surface);

  const actor = vtkActor.newInstance();
  actor.setMapper(mapper);
  actor.getProperty().setColor(
    structure.color[0] / 255,
    structure.color[1] / 255,
    structure.color[2] / 255
  );
  actor.getProperty().setOpacity(opacity);
  actor.getProperty().setInterpolationToPhong();

  const marchingMs = Math.round(performance.now() - marchingStart);
  const totalMs = Math.round(performance.now() - startedAt);
  pushDebug(
    `structure actor ms=${totalMs} (mask=${maskMs} marching=${marchingMs}) id=${structure.id} contours=${structure.contours.length} mask=${maskVolume.dimensions.join('x')} filled=${maskVolume.filledVoxelCount}`
  );

  return {
    key,
    actor,
    dispose: () => {
      actor.delete();
      mapper.delete();
      surface.delete();
      marchingCubes.delete();
      imageData.delete();
    },
  };
}
