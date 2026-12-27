import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { logClientDebug } from '../../core/debug/clientDebugLog';
import { ISODOSE_COLOURS } from '../../core/dose/doseSampling';
import { percentBase, useDoseStore } from '../../core/store/doseStore';
import { useStructureStore } from '../../core/store/structureStore';
import { useUIStore } from '../../core/store/uiStore';
import { useVolumeStore } from '../../core/store/volumeStore';
import type { ViewDirection } from '../../core/rendering/viewDirections';
import {
  createThreeDScene,
  GpuContextLostError,
  GpuUnavailableError,
  ThreeDInitError,
  type CTSurface,
  type ThreeDScene,
} from '../../core/rendering/threeDScene';
import { hasLoadedVoxels } from '../../core/rendering/threeDGeometry';
import ThreeDBeams from './ThreeDBeams';
import ThreeDOrientationMarkers from './ThreeDOrientationMarkers';
import ThreeDMenu, { IsodoseSwatch, type IsodoseChoice } from './ThreeDMenu';
import ViewportContextMenu from './ViewportContextMenu';

const VOXEL_POLL_INTERVAL_MS = 250;

/** The arrow keys turn the picture as dragging it does: [azimuth, elevation] in degrees. */
const ARROW_TURNS: Record<string, [number, number]> = {
  ArrowLeft: [-15, 0],
  ArrowRight: [15, 0],
  ArrowUp: [0, 10],
  ArrowDown: [0, -10],
};

function formatThreeDError(error: unknown, context: 'init' | 'resize' | 'render' | 'reset', seriesUID?: string | null): string {
  if (error instanceof GpuUnavailableError) {
    if (error.rendererName) {
      return `3D rendering disabled: GPU unavailable (running on ${error.rendererName}).`;
    }
    return `3D rendering needs a GPU. ${error.message}.`;
  }
  if (error instanceof ThreeDInitError) {
    return `3D viewport init failed at ${error.step}: ${error.message}`;
  }
  if (error instanceof GpuContextLostError) {
    return '3D viewport lost its GPU context (WebGL context lost). Reload to recover.';
  }
  const message = error instanceof Error ? error.message : String(error);
  switch (context) {
    case 'render':
      return `3D rendering failed for series ${seriesUID ?? 'unknown'}: ${message}`;
    case 'resize':
      return `3D viewport resize failed: ${message}`;
    case 'reset':
      return `3D camera reset failed: ${message}`;
    case 'init':
    default:
      return `3D viewport init failed: ${message}`;
  }
}

/** A body outline lets the structures inside it be seen; the others keep the scene's own opacity. */
const EXTERNAL_OPACITY = 0.15;

function rgbOf(hex: string): [number, number, number] {
  return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
}

export default function ThreeDViewport() {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ThreeDScene | null>(null);
  const [scene, setScene] = useState<ThreeDScene | null>(null);
  const renderAttemptRef = useRef(0);
  const lastRenderSignatureRef = useRef<string | null>(null);
  const [refreshRevision, setRefreshRevision] = useState(0);
  const [voxelRevision, setVoxelRevision] = useState(0);
  const [status, setStatus] = useState('Load a series to view 3D structures.');
  const [renderError, setRenderError] = useState<string | null>(null);
  const [ctReady, setCtReady] = useState(false);
  const [ctSurface, setCtSurface] = useState<CTSurface>('skin');
  const [isodoseLevel, setIsodoseLevel] = useState<number | null>(null);
  const [isIsodoseEmpty, setIsIsodoseEmpty] = useState(false);
  const [sizeRevision, setSizeRevision] = useState(0);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const isMaximized = useUIStore((state) => state.maximizedViewport === 'FOURTH');
  const toggleMaximizeViewport = useUIStore((state) => state.toggleMaximizeViewport);
  const grid = useDoseStore((state) => state.grid);
  const referenceDoseGy = useDoseStore((state) => state.referenceDoseGy);
  const isodoseLevels = useDoseStore((state) => state.isodoseLevels);
  const activeSeriesUID = useVolumeStore((state) => state.activeSeriesUID);
  const loadedSeries = useVolumeStore((state) => state.loadedSeries);
  const structureSets = useStructureStore((state) => state.structureSets);
  const activeStructureSetId = useStructureStore((state) => state.activeStructureSetId);

  const activeSeries = useMemo(
    () => loadedSeries.find((series) => series.seriesUID === activeSeriesUID) ?? null,
    [activeSeriesUID, loadedSeries]
  );

  const activeStructureSet = useMemo(() => {
    const activeById = structureSets.find((structureSet) => structureSet.id === activeStructureSetId);
    if (activeById?.referencedSeriesUID === activeSeriesUID) return activeById;
    return structureSets.find((structureSet) => structureSet.referencedSeriesUID === activeSeriesUID) ?? null;
  }, [activeSeriesUID, activeStructureSetId, structureSets]);

  const visibleStructures = useMemo(
    () =>
      (activeStructureSet?.structures ?? []).filter(
        (structure) => structure.isVisible !== false && structure.contours.length > 0
      ),
    [activeStructureSet]
  );

  // The levels and colours of the planar views. A difference is not a dose, so it has none (SRS-069 T2).
  const isodoses = useMemo<IsodoseChoice[]>(() => {
    if (!grid || grid.derived?.operation === 'difference') return [];
    const base = percentBase(grid, referenceDoseGy).gy;
    return isodoseLevels.map((level, index) => ({ level, gy: (level / 100) * base, index }));
  }, [grid, referenceDoseGy, isodoseLevels]);
  const isodose = isodoses.find(({ level }) => level === isodoseLevel) ?? null;
  const isodoseGy = isodose?.gy ?? null;
  const isodoseColour = isodose ? ISODOSE_COLOURS[isodose.index % ISODOSE_COLOURS.length] : null;

  const closeMenu = useCallback(() => setMenu(null), []);

  const pushDebug = useCallback((message: string) => {
    logClientDebug('ThreeDViewport', message);
  }, []);

  const changeCamera = useCallback(
    (label: string, change: (scene: ThreeDScene) => void) => {
      try {
        pushDebug(label);
        const current = sceneRef.current;
        if (current) change(current);
      } catch (error) {
        console.error('3D viewport camera change failed', error);
        pushDebug(`${label} error ${error instanceof Error ? error.message : String(error)}`);
        const message = formatThreeDError(error, 'reset');
        setRenderError(message);
        setStatus(message);
      }
    },
    [pushDebug]
  );

  // The volume's voxels stream in after the series becomes active and the store
  // is not told, so watch for them and re-render the scene once they are there.
  useEffect(() => {
    if (!activeSeries || hasLoadedVoxels(activeSeries.volume)) return;
    const intervalId = window.setInterval(() => {
      if (!hasLoadedVoxels(activeSeries.volume)) return;
      window.clearInterval(intervalId);
      pushDebug(`voxels loaded uid=${activeSeries.seriesUID}`);
      setVoxelRevision((revision) => revision + 1);
    }, VOXEL_POLL_INTERVAL_MS);
    return () => window.clearInterval(intervalId);
  }, [activeSeries, pushDebug]);

  const renderSignature = useMemo(() => {
    const structureSignature = visibleStructures
      .map((structure) => {
        const contourSig = structure.contours
          .map((c) => `${c.slicePosition}:${c.points.length}`)
          .join(',');
        return `${structure.id}:${structure.type}:${contourSig}`;
      })
      .join('|');

    return [
      activeSeries?.seriesUID ?? 'none',
      activeStructureSet?.id ?? 'no-structure-set',
      structureSignature,
      refreshRevision,
      voxelRevision,
    ].join('::');
  }, [activeSeries?.seriesUID, activeStructureSet?.id, refreshRevision, voxelRevision, visibleStructures]);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    let observer: ResizeObserver | null = null;

    try {
      const scene = createThreeDScene(element);
      sceneRef.current = scene;
      setScene(scene);
      const { width, height } = element.getBoundingClientRect();
      pushDebug(`init ok size=${Math.round(width)}x${Math.round(height)}`);
      observer = new ResizeObserver(() => {
        try {
          const { width: nextWidth, height: nextHeight } = element.getBoundingClientRect();
          pushDebug(`resize ${Math.round(nextWidth)}x${Math.round(nextHeight)}`);
          scene.resize();
          setSizeRevision((revision) => revision + 1);
        } catch (error) {
          console.error('3D viewport resize failed', error);
          pushDebug(`resize error ${error instanceof Error ? error.message : String(error)}`);
          const message = formatThreeDError(error, 'resize');
          setRenderError(message);
          setStatus(message);
        }
      });
      observer.observe(element);
    } catch (error) {
      console.error('3D viewport initialization failed', error);
      pushDebug(`init error ${error instanceof Error ? error.message : String(error)}`);
      sceneRef.current = null;
      setScene(null);
      const message = formatThreeDError(error, 'init');
      setRenderError(message);
      setStatus(message);
      return;
    }

    return () => {
      observer?.disconnect();
      try {
        sceneRef.current?.destroy();
        pushDebug('destroy ok');
      } catch (error) {
        console.error('3D viewport teardown failed', error);
        pushDebug(`destroy error ${error instanceof Error ? error.message : String(error)}`);
      }
      sceneRef.current = null;
      setScene(null);
      lastRenderSignatureRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!scene) return;
    try {
      const layer = grid && isodoseGy !== null && isodoseColour ? { grid, levelGy: isodoseGy, colour: rgbOf(isodoseColour) } : null;
      setIsIsodoseEmpty(!scene.setIsodose(layer) && layer !== null);
    } catch (error) {
      console.error('3D isodose failed', error);
      setRenderError(`The isodose surface cannot be shown: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [scene, grid, isodoseGy, isodoseColour]);

  useEffect(() => {
    if (renderError) {
      setRenderError(null);
    }
    setCtReady(false);
  }, [activeSeriesUID, refreshRevision]);

  useEffect(() => {
    if (!activeSeries) {
      lastRenderSignatureRef.current = null;
      pushDebug('series cleared');
      return;
    }

    pushDebug(
      `series active uid=${activeSeries.seriesUID} dims=${activeSeries.volume.dimensions.join('x')} structures=${visibleStructures.length}`
    );
  }, [activeSeries, visibleStructures.length]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (lastRenderSignatureRef.current === renderSignature) {
      pushDebug(`render skipped signature=${renderSignature}`);
      return;
    }

    const contourCount = visibleStructures.reduce(
      (total, structure) => total + structure.contours.length,
      0
    );
    const attempt = renderAttemptRef.current + 1;
    pushDebug(
      `render queued #${attempt} series=${activeSeries?.seriesUID ?? 'none'} structures=${visibleStructures.length} contours=${contourCount}`
    );

    // Defer the render until the browser is idle so the 2D viewports
    // (axial/sagittal/coronal) commit their first frame before we start the
    // heavy marching-cubes work. requestIdleCallback is the right primitive —
    // it fires after layout/paint, never on the same tick as React's commit.
    // The 2-second timeout is the fail-safe so we still render even on a
    // page that never goes idle (e.g. continuous animations elsewhere). The
    // AbortController lets us cancel an in-flight render if the user
    // switches series mid-flight; the async renderSnapshot checks the
    // signal between structures.
    renderAttemptRef.current = attempt;
    const abort = new AbortController();
    let scheduleHandle: number | null = null;
    let timeoutHandle: number | null = null;
    const ric = window.requestIdleCallback;
    const cic = window.cancelIdleCallback;

    const startSnapshot = () => {
      if (abort.signal.aborted) return;
      const snapshot = {
        volume: activeSeries?.volume ?? null,
        structures: visibleStructures.map((structure) => ({
          structure,
          opacity: structure.type === 'EXTERNAL' ? EXTERNAL_OPACITY : undefined,
        })),
      };
      pushDebug(
        `render start #${attempt} volume=${snapshot.volume?.seriesUID ?? 'none'} structures=${snapshot.structures.length}`
      );

      const renderStart = performance.now();
      scene
        .renderSnapshot(snapshot, { signal: abort.signal })
        .then((renderResult) => {
          if (abort.signal.aborted) {
            pushDebug(`render aborted #${attempt}`);
            return;
          }
          lastRenderSignatureRef.current = renderSignature;
          const elapsedMs = Math.round(performance.now() - renderStart);
          pushDebug(
            `render done #${attempt} ms=${elapsedMs} structureCount=${renderResult.structureCount} ctReady=${renderResult.ctReady}${
              renderResult.cancelled ? ' cancelled=true' : ''
            }`
          );

          setRenderError(null);
          setCtReady(renderResult.ctReady);

          const { structureCount, ctReady: newCtReady } = renderResult;
          if (!activeSeries) {
            setStatus('Load a series to view 3D structures.');
            return;
          }
          const structPart =
            structureCount === 0
              ? 'No visible 3D structures yet.'
              : `${structureCount} visible structure${structureCount === 1 ? '' : 's'}`;
          setStatus(newCtReady ? `CT surface ready · ${structPart}` : structPart);
        })
        .catch((error: unknown) => {
          if (abort.signal.aborted) return;
          console.error('3D viewport render failed', error);
          pushDebug(
            `render error #${attempt} ms=${Math.round(performance.now() - renderStart)} ${error instanceof Error ? error.message : String(error)}`
          );
          const message = formatThreeDError(error, 'render', activeSeries?.seriesUID ?? null);
          setRenderError(message);
          setStatus(message);
        });
    };

    if (typeof ric === 'function') {
      scheduleHandle = ric(startSnapshot, { timeout: 2000 });
    } else {
      // Older Safari and the jsdom test runner don't expose
      // requestIdleCallback. Use a small setTimeout — gives React's commit
      // and a paint a chance, then fires.
      timeoutHandle = window.setTimeout(startSnapshot, 16);
    }

    return () => {
      abort.abort();
      if (scheduleHandle != null && typeof cic === 'function') cic(scheduleHandle);
      if (timeoutHandle != null) window.clearTimeout(timeoutHandle);
    };
  }, [activeSeries, refreshRevision, renderSignature, visibleStructures]);

  const viewFrom = (direction: ViewDirection) => changeCamera(`view direction ${direction}`, (current) => current.setViewDirection(direction));
  const chooseCTSurface = (surface: CTSurface) => {
    setCtSurface(surface);
    // Bone is built when it is first asked for, which can take a moment: let the menu close first.
    window.setTimeout(() => sceneRef.current?.setCTSurface(surface), 0);
  };
  const shownScene = activeSeries && !renderError ? scene : null;

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-black"
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <div
        ref={containerRef}
        className="absolute inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
        aria-label="3D viewport"
        tabIndex={0}
        onKeyDown={(event) => {
          const turn = ARROW_TURNS[event.key];
          if (!turn || renderError || event.ctrlKey || event.metaKey || event.altKey) return;
          event.preventDefault();
          event.stopPropagation();
          changeCamera(`rotate ${turn.join(' ')}`, (current) => current.rotateCamera(...turn));
        }}
      />
      <ThreeDBeams
        scene={shownScene}
        volume={activeSeries?.volume ?? null}
        patientPosition={activeSeries?.series.patientPosition ?? ''}
        sizeRevision={sizeRevision}
      />
      <ThreeDOrientationMarkers scene={shownScene} onView={viewFrom} />
      {/* What the picture shows by itself is told to screen readers only. */}
      <p className="sr-only">{renderError ? null : status}</p>
      <div className={`pointer-events-none absolute bottom-1 left-2 right-2 truncate font-mono text-[11px] ${renderError ? 'text-red-400' : 'text-orange-200 opacity-75'}`}>
        {renderError}
        {isodose && !renderError ? <><IsodoseSwatch index={isodose.index} /> {`${isodose.level}% · ${isodose.gy.toFixed(2)} Gy`}</> : null}
        {isIsodoseEmpty ? ' · No dose at the chosen isodose level' : ''}
      </div>
      {menu ? (
        <ViewportContextMenu orientation="FOURTH" isMaximized={isMaximized} onMaximize={toggleMaximizeViewport} x={menu.x} y={menu.y} onClose={closeMenu}>
          <ThreeDMenu
            hasSeries={activeSeries !== null}
            hasFailed={renderError !== null}
            ctReady={ctReady}
            ctSurface={ctSurface}
            isodoses={isodoses}
            isodose={isodose}
            onView={viewFrom}
            onReset={() => changeCamera('reset camera', (current) => current.resetCamera())}
            onCTSurface={chooseCTSurface}
            onIsodose={setIsodoseLevel}
            onRefresh={() => setRefreshRevision((revision) => revision + 1)}
          />
        </ViewportContextMenu>
      ) : null}
    </div>
  );
}
