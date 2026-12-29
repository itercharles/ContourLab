import { useCallback, useEffect, useRef, useState } from 'react';
import { ViewportManager } from '../../core/rendering/ViewportManager';
import { MPRController, VIEWPORT_IDS } from '../../core/rendering/MPRController';
import { imagesPending, useVolumeStore } from '../../core/store/volumeStore';
import { releaseOtherPatients } from '../../core/dicom/volumeRelease';
import { useUIStore } from '../../core/store/uiStore';
import { brushSizingActive, stepBrushSize } from '../../core/input/viewerShortcuts';
import { logClientDebug } from '../../core/debug/clientDebugLog';
import ContourErrorBoundary from './ContourErrorBoundary';
import BeamLayer from './BeamLayer';
import ContourOverlay from './ContourOverlay';
import OrientationMarkers from './OrientationMarkers';
import ToolOptions from './ToolOptions';
import StructureQuickCreate from './StructureQuickCreate';
import ContourToolOptions from './ContourToolOptions';
import ViewportContextMenu from './ViewportContextMenu';
import FourthViewport from './FourthViewport';
import DoseLayer from './DoseLayer';

interface ViewportPanelProps {
  id: string;
  label: string;
  orientation: 'AXIAL' | 'SAGITTAL' | 'CORONAL';
  onReady: (id: string, el: HTMLDivElement) => void;
}

const MAXIMIZED_CLASS = 'col-span-2 row-span-2';

function layoutClass(maximized: string | null, orientation: string): string {
  if (!maximized) return '';
  return maximized === orientation ? MAXIMIZED_CLASS : 'hidden';
}

interface InteractiveViewportLike {
  getZoom?: () => number;
  setZoom?: (value: number) => void;
  scroll?: (delta: number) => void;
  render?: () => void;
}

function ViewportPanel({ id, label, orientation, onReady }: ViewportPanelProps) {
  const elRef = useRef<HTMLDivElement>(null);
  // The wheel is taken on the whole panel, so it also works over the contour overlay while a
  // contour tool is active (the overlay sits beside the image element, not inside it).
  const panelRef = useRef<HTMLDivElement>(null);
  const [viewportElement, setViewportElement] = useState<HTMLDivElement | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const activeViewport = useUIStore((s) => s.activeViewport);
  const setActiveViewport = useUIStore((s) => s.setActiveViewport);
  const maximizedViewport = useUIStore((s) => s.maximizedViewport);
  const toggleMaximizeViewport = useUIStore((s) => s.toggleMaximizeViewport);
  const patientPosition = useVolumeStore(
    (s) => s.loadedSeries.find((series) => series.seriesUID === s.activeSeriesUID)?.series.patientPosition
  );

  const isActive = activeViewport === orientation;
  const isMaximized = maximizedViewport === orientation;
  const isDosePanelOpen = useUIStore((s) => s.rightSidebarOpen);

  useEffect(() => {
    if (elRef.current) {
      setViewportElement(elRef.current);
      onReady(id, elRef.current);
    }
  }, [id, onReady]);

  useEffect(() => {
    const element = panelRef.current;
    if (!element) return;

    const handleWheel = (event: WheelEvent) => {
      const viewport = ViewportManager.getRenderingEngine()?.getViewport(id) as
        | InteractiveViewportLike
        | undefined;
      if (!viewport) return;

      event.preventDefault();

      // Shift with the wheel sizes the Brush or Eraser instead of scrolling (some systems turn a
      // Shift+wheel into a horizontal scroll, so deltaX counts too).
      if (event.shiftKey && brushSizingActive()) {
        const delta = event.deltaY || event.deltaX;
        if (delta !== 0) stepBrushSize(delta < 0 ? 1 : -1);
        return;
      }

      if (event.ctrlKey || event.metaKey) {
        const currentZoom = viewport.getZoom?.();
        if (!currentZoom || !viewport.setZoom) return;

        const factor = event.deltaY < 0 ? 1.12 : 0.9;
        viewport.setZoom(currentZoom * factor);
        viewport.render?.();
        return;
      }

      viewport.scroll?.(event.deltaY > 0 ? 1 : -1);
      viewport.render?.();
    };

    element.addEventListener('wheel', handleWheel, { passive: false });
    return () => element.removeEventListener('wheel', handleWheel);
  }, [id]);

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY });
  };

  return (
    <div
      ref={panelRef}
      className={`relative bg-black overflow-hidden ${layoutClass(maximizedViewport, orientation)} ${isActive ? 'ring-1 ring-blue-500' : ''}`}
      onClick={() => setActiveViewport(orientation)}
      onContextMenu={handleContextMenu}
    >
      <div
        ref={elRef}
        data-viewport-id={id}
        className="w-full h-full"
      />
      <DoseLayer viewportId={id} viewportElement={viewportElement} label={label} hasLegend={!isDosePanelOpen && orientation === (maximizedViewport ?? 'AXIAL')} />
      <BeamLayer viewportId={id} viewportElement={viewportElement} label={label} />
      <ContourErrorBoundary label={label}>
        <ContourOverlay
          viewportId={id}
          viewportElement={viewportElement}
          orientation={orientation}
        />
      </ContourErrorBoundary>
      <OrientationMarkers
        viewportId={id}
        viewportElement={viewportElement}
        patientPosition={orientation === 'AXIAL' ? patientPosition : undefined}
      />
      <span className="absolute top-1 left-1 text-[11px] font-mono text-[#f97316] bg-black/50 px-1 py-0.5 pointer-events-none select-none z-10">
        {label}
      </span>
      <ContourToolOptions orientation={orientation} />
      {contextMenu && (
        <ViewportContextMenu
          orientation={orientation}
          isMaximized={isMaximized}
          onMaximize={toggleMaximizeViewport}
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}

export default function ImageViewer() {
  const containerRef = useRef<HTMLDivElement>(null);
  const activeSeriesUID = useVolumeStore((s) => s.activeSeriesUID);
  // The image set itself, not the list: adding or releasing another one must not set the views up again.
  const activeSeries = useVolumeStore((s) => s.loadedSeries.find((series) => series.seriesUID === s.activeSeriesUID));
  const waitingForImages = useVolumeStore(imagesPending);
  const windowLevelPreset = useUIStore((s) => s.windowLevelPreset);
  const maximizedViewport = useUIStore((s) => s.maximizedViewport);
  const resetMaximizeViewport = useUIStore((s) => s.resetMaximizeViewport);
  const crosshairsEnabled = useUIStore((s) => s.crosshairsEnabled);
  const [viewportsReady, setViewportsReady] = useState(false);

  // Track whether we've set up the tool group yet
  const setupDone = useRef(false);
  const readyViewportIds = useRef(new Set<string>());
  const prevActiveSeriesUID = useRef<string | null>(null);
  const volumeQueue = useRef<Promise<void>>(Promise.resolve());

  const pushDebugEvent = useCallback((message: string) => {
    logClientDebug('ImageViewer', message);
  }, []);

  const handleViewportReady = useCallback(async (id: string, el: HTMLDivElement): Promise<boolean> => {
    try {
      await ViewportManager.init();
      const existingViewport = ViewportManager.getRenderingEngine()?.getViewport(id);
      if (existingViewport) {
        return true;
      }

      const orientation = id === VIEWPORT_IDS.AXIAL
        ? 'AXIAL'
        : id === VIEWPORT_IDS.SAGITTAL
          ? 'SAGITTAL'
          : 'CORONAL';
      await ViewportManager.enableElement(id, el, orientation as 'AXIAL' | 'SAGITTAL' | 'CORONAL');
      return true;
    } catch (err) {
      const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      pushDebugEvent(`ready:error ${id} ${message}`);
      console.error(`Failed to enable viewport ${id}:`, err);
      return false;
    }
  }, [pushDebugEvent]);

  // After all three viewports are ready, set up tool group once
  const onReady = useCallback(async (id: string, el: HTMLDivElement) => {
    const ok = await handleViewportReady(id, el);
    if (!ok) return;

    readyViewportIds.current.add(id);
    if (readyViewportIds.current.size === 3 && !setupDone.current) {
      setupDone.current = true;
      try {
        // MPRController.setup requires a volumeId; pass empty string for initial setup
        // It will be re-called when a volume is loaded
        await MPRController.setup('');
        if (crosshairsEnabled) {
          await MPRController.enableCrosshairs();
        }
        pushDebugEvent('toolgroup:setup');
        setViewportsReady(true);
      } catch (err) {
        const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        pushDebugEvent(`toolgroup:error ${message}`);
        console.error('MPRController setup failed:', err);
      }
    }
  }, [handleViewportReady, pushDebugEvent]);

  // When active series changes, load volume into viewports
  useEffect(() => {
    if (!viewportsReady) return;
    if (!activeSeries) return;

    const volumeId = activeSeries.cornerstoneVolumeId;

    // AbortSignal scopes the per-viewport first-paint listeners to this
    // effect. If the user switches series before CORNERSTONE_IMAGE_RENDERED
    // fires (or fires on the wrong viewport pass), the cleanup aborts the
    // controller and the listeners are removed automatically — no
    // dangling-listener leak per the review feedback.
    const abort = new AbortController();
    // Separate from the controller, which the first paint aborts too.
    let superseded = false;
    const applyVolume = async () => {
      if (superseded) return;
      const t0 = performance.now();
      try {
        pushDebugEvent(`volume:start ${volumeId}`);
        // Re-setup tool group with the actual volume id
        await MPRController.setup(volumeId);
        if (crosshairsEnabled) {
          await MPRController.enableCrosshairs();
        }
        if (superseded) return;
        const tToolgroup = performance.now();
        if (import.meta.env.DEV) {
          pushDebugEvent(`volume:toolgroup ${volumeId} ms=${Math.round(tToolgroup - t0)}`);
        }

        await Promise.all([
          ViewportManager.setVolume(VIEWPORT_IDS.AXIAL, volumeId),
          ViewportManager.setVolume(VIEWPORT_IDS.SAGITTAL, volumeId),
          ViewportManager.setVolume(VIEWPORT_IDS.CORONAL, volumeId),
        ]);
        if (superseded) return;
        useVolumeStore.getState().setImagesPending(null);
        void releaseOtherPatients(activeSeries.seriesUID).catch((err: unknown) => {
          pushDebugEvent(`volume:release:error ${err instanceof Error ? err.message : String(err)}`);
        });
        const tSetVolume = performance.now();
        ViewportManager.setWindowLevel(VIEWPORT_IDS.AXIAL, windowLevelPreset);
        ViewportManager.setWindowLevel(VIEWPORT_IDS.SAGITTAL, windowLevelPreset);
        ViewportManager.setWindowLevel(VIEWPORT_IDS.CORONAL, windowLevelPreset);
        if (import.meta.env.DEV) {
          pushDebugEvent(
            `volume:done ${volumeId} setVolume=${Math.round(tSetVolume - tToolgroup)} total=${Math.round(performance.now() - t0)}`
          );
        }

        // Time-to-first-paint per 2D viewport. setVolume returns once the
        // actor is wired up, but the GPU 3D-texture upload + first MPR
        // composition happens asynchronously after. Listen for
        // CORNERSTONE_IMAGE_RENDERED once per viewport — the AbortSignal
        // both removes the listener after a one-shot fire and on series
        // switch. Gated to DEV since this is profiling-only.
        if (import.meta.env.DEV) {
          for (const id of [VIEWPORT_IDS.AXIAL, VIEWPORT_IDS.SAGITTAL, VIEWPORT_IDS.CORONAL] as const) {
            const element = document.querySelector(`[data-viewport-id="${id}"]`) as HTMLDivElement | null;
            if (!element) continue;
            const onFirstRender = () => {
              const elapsed = Math.round(performance.now() - t0);
              pushDebugEvent(`viewport:first-paint ${id} ms=${elapsed}`);
              abort.abort();
            };
            element.addEventListener('CORNERSTONE_IMAGE_RENDERED', onFirstRender, {
              once: true,
              signal: abort.signal,
            });
          }
        }
      } catch (err) {
        const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        pushDebugEvent(`volume:error ${volumeId} ${message}`);
        console.error('Failed to set volume on viewports:', err);
      }
    };

    // One at a time: a slower earlier image set would otherwise land on the views after this one.
    volumeQueue.current = volumeQueue.current.then(applyVolume);
    return () => {
      superseded = true;
      abort.abort();
    };
  }, [activeSeries, crosshairsEnabled, pushDebugEvent, viewportsReady, windowLevelPreset]);

  // ResizeObserver on the container
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const observer = new ResizeObserver(() => {
      ViewportManager.resize();
    });
    observer.observe(el);

    return () => observer.disconnect();
  }, []);

  // Panels stay mounted across maximize/restore; only their layout changes, so re-fit the
  // Cornerstone viewports once the new layout has been applied.
  useEffect(() => {
    const frame = requestAnimationFrame(() => ViewportManager.resize());
    return () => cancelAnimationFrame(frame);
  }, [maximizedViewport]);

  // Reset maximize state when active series changes (patient changes)
  useEffect(() => {
    if (activeSeriesUID && activeSeriesUID !== prevActiveSeriesUID.current) {
      resetMaximizeViewport();
    }
    prevActiveSeriesUID.current = activeSeriesUID;
  }, [activeSeriesUID, resetMaximizeViewport]);

  // Handle Escape key to reset maximize state
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && maximizedViewport) {
        resetMaximizeViewport();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [maximizedViewport, resetMaximizeViewport]);

  useEffect(() => {
    return () => {
      readyViewportIds.current.clear();
      setupDone.current = false;
      MPRController.destroy();
      ViewportManager.destroy();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative h-full min-h-0 flex-1 bg-[var(--color-border)] focus:outline-none"
      tabIndex={0}
    >
      <ToolOptions />
      <StructureQuickCreate />
      {waitingForImages && (
        <p role="status" className="pointer-events-none absolute left-1/2 top-2 z-20 -translate-x-1/2 rounded border border-[var(--color-border)] bg-black/80 px-2 py-1 text-xs text-yellow-400">
          The views do not show the images of this image set yet.
        </p>
      )}
      <div className="grid h-full grid-cols-2 grid-rows-2 gap-[1px]">
        <ViewportPanel
          id={VIEWPORT_IDS.AXIAL}
          label="AXIAL"
          orientation="AXIAL"
          onReady={onReady}
        />
        <ViewportPanel
          id={VIEWPORT_IDS.SAGITTAL}
          label="SAGITTAL"
          orientation="SAGITTAL"
          onReady={onReady}
        />
        <ViewportPanel
          id={VIEWPORT_IDS.CORONAL}
          label="CORONAL"
          orientation="CORONAL"
          onReady={onReady}
        />
        <FourthViewport className={layoutClass(maximizedViewport, 'FOURTH')} />
      </div>
    </div>
  );
}
