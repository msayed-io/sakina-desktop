import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { MushafPageTheme } from '@/components/MushafPageRenderer';
import { getMushafBookBox } from '@/services/MushafSpreadPlanner';
import type { MushafRect, MushafSpreadPlan } from '@/services/MushafSpreadPlanner';
import type { SurfaceKey, SurfaceProvider } from '@/mushaf-surface/surfaceProvider';
import SurfaceStage, { type SurfaceStageHandle } from '@/mushaf-surface/SurfaceStage';
import { publicAssetUrl } from '@/utils/publicAssetUrl';
import '@/mushaf-engine/mushaf-fold.css';

const PAGE_COUNT = 604;
const COVER_ART = publicAssetUrl('images/mushaf/cover-medallion.png');
const HEADER_FRAME = publicAssetUrl('images/quran/surah-header-frame.webp');

function preloadCoverArtwork(): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.decoding = 'sync';
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = COVER_ART;
  });
}

interface FoldApi {
  setPage: (pageId: number) => void;
  next: () => void;
  previous: () => void;
  closeBook: () => void;
  canTurn: (dir: 1 | -1) => boolean;
  refreshPages: (keys: number[]) => void;
  layout: (width: number, height: number, dpr: number, mode?: 'spread' | 'single') => void;
  draw: () => void;
  isSettled: () => boolean;
  dispose: () => void;
}

export interface FoldNavigation {
  next: () => void;
  previous: () => void;
  closeBook: () => void;
  canTurn: (direction: 'next' | 'previous') => boolean;
  isSettled: () => boolean;
}

interface Props {
  plan: MushafSpreadPlan;
  /** Stage origin: plans are stage-local while the WebGL host is viewport-local. */
  stage: MushafRect;
  devicePixelRatio: number;
  theme: MushafPageTheme;
  themeRevision: string;
  pageBackground: string;
  coverTokens: { dark: boolean; board: [number, number, number]; stamp: [number, number, number]; lining: string };
  coverEnabled: boolean;
  highlightedVerseKey: string | null;
  selectedVerseKey: string | null;
  playingVerseKey: string | null;
  eventRootRef: RefObject<HTMLElement | null>;
  onSettledPage: (pageId: number) => void;
  onUnavailable: (reason: 'context-lost' | 'surface-error' | 'unsupported') => void;
  onReady: (ready: boolean) => void;
  onNavigationReady: (navigation: FoldNavigation | null) => void;
  onPresentationApplied: (plan: MushafSpreadPlan) => void;
}

interface GeometrySnapshot {
  plan: MushafSpreadPlan;
  box: ReturnType<typeof getMushafBookBox>;
  dpr: number;
  visualKey: string;
  themeRevision: string;
  layoutKey: string;
  surfaceKey: string;
}

interface PendingPresentationCommit {
  geometry: GeometrySnapshot;
  pages: number[];
  applyLayout: boolean;
  refreshSurfaces: boolean;
  setPage: boolean;
}

function pageWindow(plan: MushafSpreadPlan): number[] {
  const center = plan.mode === 'spread' ? plan.anchorPage : plan.activePage;
  const radius = plan.mode === 'spread' ? 4 : 2;
  const start = Math.max(1, center - radius);
  const end = Math.min(PAGE_COUNT, center + radius);
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

function initialPageSet(plan: MushafSpreadPlan): number[] {
  const visiblePages = [...new Set(plan.slots.map((slot) => slot.pageNumber))]
    .filter((pageId) => Number.isInteger(pageId) && pageId >= 1 && pageId <= PAGE_COUNT);
  return visiblePages.length > 0 ? visiblePages : [plan.activePage];
}

function omittedHingeEdge(plan: MushafSpreadPlan, pageId: number): 'left' | 'right' | null {
  if (plan.mode !== 'spread' || pageId < 1) return null;
  // Odd pages are on the right and even pages on the left; omit only their
  // opposing edges so the V9 UV hinge remains the sole interior treatment.
  return pageId % 2 === 1 ? 'left' : 'right';
}

function keyForGeometry(provider: SurfaceProvider, pageId: number, geometry: GeometrySnapshot): SurfaceKey {
  return provider.keyFor(
    pageId,
    geometry.plan.pageWidth,
    geometry.plan.pageHeight,
    geometry.dpr,
    omittedHingeEdge(geometry.plan, pageId),
  );
}

function sameNumber(left: number, right: number): boolean {
  return Math.abs(left - right) < 0.01;
}

function resizeTransform(from: GeometrySnapshot | null, to: GeometrySnapshot): string | undefined {
  if (!from || from.layoutKey === to.layoutKey || from.box.width <= 0 || from.box.height <= 0) return undefined;
  const scale = Math.min(to.box.width / from.box.width, to.box.height / from.box.height);
  if (!Number.isFinite(scale) || scale <= 0) return undefined;
  const fittedWidth = from.box.width * scale;
  const fittedHeight = from.box.height * scale;
  const dx = to.box.left - from.box.left + (to.box.width - fittedWidth) / 2;
  const dy = to.box.top - from.box.top + (to.box.height - fittedHeight) / 2;
  return `matrix(${scale}, 0, 0, ${scale}, ${dx}, ${dy})`;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

export default function MushafFoldSurface({
  plan,
  stage,
  devicePixelRatio,
  theme,
  themeRevision,
  pageBackground,
  coverTokens,
  coverEnabled,
  highlightedVerseKey,
  selectedVerseKey,
  playingVerseKey,
  eventRootRef,
  onSettledPage,
  onUnavailable,
  onReady,
  onNavigationReady,
  onPresentationApplied,
}: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<SurfaceStageHandle | null>(null);
  const engineRef = useRef<FoldApi | null>(null);
  const providerRef = useRef<SurfaceProvider | null>(null);
  const boardCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const visualKeyRef = useRef('');
  const themeRevisionRef = useRef(themeRevision);
  const themeRef = useRef(theme);
  const pageBackgroundRef = useRef(pageBackground);
  const coverTokensRef = useRef(coverTokens);
  const callbacksRef = useRef({ onSettledPage, onUnavailable, onReady, onNavigationReady, onPresentationApplied });
  const lastEnginePageRef = useRef(plan.activePage);
  const appliedGeometryRef = useRef<GeometrySnapshot | null>(null);
  const currentSurfaceGeometryRef = useRef<GeometrySnapshot | null>(null);
  const readyPageIdsRef = useRef<Set<number>>(new Set());
  const latestGeometryRef = useRef<GeometrySnapshot | null>(null);
  const pendingCommitRef = useRef<PendingPresentationCommit | null>(null);
  const [ready, setReady] = useState(false);
  const [appliedGeometry, setAppliedGeometry] = useState<GeometrySnapshot | null>(null);
  const [commitVersion, setCommitVersion] = useState(0);

  const visualKey = JSON.stringify([
    themeRevision,
    pageBackground,
    highlightedVerseKey,
    selectedVerseKey,
    playingVerseKey,
  ]);
  const bookBox = useMemo(() => {
    const localBox = getMushafBookBox(plan);
    return {
      ...localBox,
      left: localBox.left + stage.left,
      top: localBox.top + stage.top,
      axisX: localBox.axisX + stage.left,
    };
  }, [plan, stage.left, stage.top]);
  const geometry = useMemo<GeometrySnapshot>(() => {
    const dpr = Math.min(devicePixelRatio || 1, 3);
    const layoutKey = [
      plan.mode,
      bookBox.left.toFixed(4),
      bookBox.top.toFixed(4),
      bookBox.width.toFixed(4),
      bookBox.height.toFixed(4),
      bookBox.axisX.toFixed(4),
      plan.pageWidth.toFixed(4),
      plan.pageHeight.toFixed(4),
      dpr.toFixed(3),
    ].join('|');
    return {
      plan,
      box: bookBox,
      dpr,
      visualKey,
      themeRevision,
      layoutKey,
      surfaceKey: `${layoutKey}|${plan.key}|${plan.activePage}|${themeRevision}|${visualKey}`,
    };
  }, [bookBox, devicePixelRatio, plan, themeRevision, visualKey]);
  const stableGeometry = appliedGeometryRef.current ?? appliedGeometry;
  const renderedGeometry = stableGeometry ?? geometry;
  const pendingResizeTransform = resizeTransform(stableGeometry, geometry);

  latestGeometryRef.current = geometry;
  visualKeyRef.current = visualKey;
  themeRevisionRef.current = themeRevision;
  themeRef.current = theme;
  pageBackgroundRef.current = pageBackground;
  coverTokensRef.current = coverTokens;
  callbacksRef.current = { onSettledPage, onUnavailable, onReady, onNavigationReady, onPresentationApplied };

  const queuePresentationCommit = (commit: PendingPresentationCommit) => {
    pendingCommitRef.current = commit;
    setCommitVersion((version) => version + 1);
  };

  /* Apply only a fully prepared surface revision. Geometry, mode, page mapping,
     canvas bounds, camera and hit regions commit in this one pre-paint task. */
  useLayoutEffect(() => {
    const commit = pendingCommitRef.current;
    const engine = engineRef.current;
    if (!ready || !commit || !engine) return;
    const current = latestGeometryRef.current;
    if (!current || current.surfaceKey !== commit.geometry.surfaceKey) {
      pendingCommitRef.current = null;
      return;
    }

    if (commit.refreshSurfaces) {
      currentSurfaceGeometryRef.current = commit.geometry;
      readyPageIdsRef.current = new Set(commit.pages);
    }
    if (commit.applyLayout) {
      engine.layout(commit.geometry.box.width, commit.geometry.box.height, commit.geometry.dpr, commit.geometry.plan.mode);
    }
    if (commit.setPage && lastEnginePageRef.current !== commit.geometry.plan.activePage) {
      engine.setPage(commit.geometry.plan.activePage);
      lastEnginePageRef.current = commit.geometry.plan.activePage;
    }
    if (commit.refreshSurfaces) {
      engine.refreshPages([...commit.pages, 0, -1, -2]);
    }
    appliedGeometryRef.current = commit.geometry;
    setAppliedGeometry(commit.geometry);
    callbacksRef.current.onPresentationApplied(commit.geometry.plan);
    pendingCommitRef.current = null;
  }, [commitVersion, ready]);

  /* Boot once. Resizes and mode changes update this engine instead of disposing
     it; the initial pair is prepared before WebGL becomes visible. */
  useEffect(() => {
    if (!canvasRef.current || !hostRef.current || engineRef.current) return undefined;
    let cancelled = false;
    const controller = new AbortController();
    let provider: SurfaceProvider | null = null;
    let engine: FoldApi | null = null;

    const boot = async () => {
      const coverArtwork = coverEnabled ? preloadCoverArtwork() : undefined;
      const [{ createFoldEngine }, { createSurfaceProvider }] = await Promise.all([
        import('@/mushaf-engine/engine'),
        import('@/mushaf-surface/surfaceProvider'),
      ]);
      if (cancelled) return;
      const stage = stageRef.current;
      const eventRoot = eventRootRef.current;
      if (!stage || !eventRoot || !canvasRef.current || !hostRef.current) throw new Error('reader-host-not-ready');

      const boardCanvas = document.createElement('canvas');
      boardCanvas.width = 64;
      boardCanvas.height = 104;
      boardCanvasRef.current = boardCanvas;
      const paintBoard = () => {
        const context = boardCanvas.getContext('2d');
        if (!context) return;
        context.fillStyle = coverTokensRef.current.lining;
        context.fillRect(0, 0, boardCanvas.width, boardCanvas.height);
      };
      paintBoard();

      const isCurrentKey = (key: SurfaceKey) => {
        const current = latestGeometryRef.current;
        return Boolean(current
          && sameNumber(key.width, current.plan.pageWidth)
          && sameNumber(key.height, current.plan.pageHeight)
          && sameNumber(key.scale, current.dpr)
          && key.themeRevision === themeRevisionRef.current
          && key.visualRevision === visualKeyRef.current
          && key.omittedBorderEdge === omittedHingeEdge(current.plan, key.pageId));
      };
      provider = createSurfaceProvider({
        stage: { acquire: (pageId, width, height, signal) => stage.acquire(pageId, width, height, signal) },
        background: () => pageBackgroundRef.current,
        paperStops: () => themeRef.current.paperStops,
        paperFiber: () => themeRef.current.paperFiber,
        paperEdge: () => themeRef.current.paperEdge,
        omittedBorderEdge: (pageId) => {
          const current = latestGeometryRef.current;
          return current ? omittedHingeEdge(current.plan, pageId) : null;
        },
        isCurrentKey,
        images: () => ({ 'surah-header-frame.webp': HEADER_FRAME }),
        themeRevision: () => themeRevisionRef.current,
        visualRevision: () => visualKeyRef.current,
        fontRevision: (pageId) => `qcf-v2:${pageId}`,
        maxEntries: 18,
      });
      providerRef.current = provider;

      const surfaceFor = (pageId: number) => {
        if (pageId === 0) return boardCanvas;
        if (pageId > 0 && !readyPageIdsRef.current.has(pageId)) return null;
        const surfaceGeometry = currentSurfaceGeometryRef.current ?? latestGeometryRef.current;
        if (!surfaceGeometry || !provider) return null;
        const key = keyForGeometry(provider, pageId, surfaceGeometry);
        return provider.getPrepared(key)?.canvas ?? null;
      };

      let initialGeometry = latestGeometryRef.current;
      if (!initialGeometry) throw new Error('reader-geometry-not-ready');
      while (!cancelled) {
        // Only the page(s) that must be painted on the first frame block the
        // fold handoff. Neighbouring pages are still warmed after the engine
        // is visible, so the book, cover and page-turn system remain intact.
        const pages = initialPageSet(initialGeometry.plan);
        const keys = pages.map((pageId) => keyForGeometry(provider as SurfaceProvider, pageId, initialGeometry as GeometrySnapshot));
        try {
          await Promise.all(keys.map((key) => (provider as SurfaceProvider).prepare(key, controller.signal)));
        } catch (error) {
          if (cancelled || controller.signal.aborted) return;
          if (isAbortError(error)) {
            initialGeometry = latestGeometryRef.current;
            if (!initialGeometry) throw error;
            continue;
          }
          throw error;
        }
        if (cancelled) return;
        const latest = latestGeometryRef.current;
        if (latest?.surfaceKey === initialGeometry.surfaceKey) break;
        if (!latest) throw new Error('reader-geometry-not-ready');
        initialGeometry = latest;
      }
      if (cancelled || !canvasRef.current || !hostRef.current) return;

      currentSurfaceGeometryRef.current = initialGeometry;
      readyPageIdsRef.current = new Set(initialPageSet(initialGeometry.plan));
      engine = await createFoldEngine({
        canvas: canvasRef.current,
        hit: hostRef.current,
        eventRoot,
        mode: initialGeometry.plan.mode,
        pageCount: PAGE_COUNT,
        primaryPage: initialGeometry.plan.activePage,
        withCover: coverEnabled,
        coverInitiallyClosed: false,
        surfaceFor,
        theme: () => coverTokensRef.current,
        onSpread: (info) => {
          const settledPage = info.right ?? info.left;
          if (settledPage && settledPage > 0) {
            lastEnginePageRef.current = settledPage;
            callbacksRef.current.onSettledPage(settledPage);
          }
        },
        onFail: (reason) => {
          if (!cancelled) callbacksRef.current.onUnavailable(reason);
        },
        coverArtworkUrl: COVER_ART,
        coverArtwork,
      });
      if (cancelled) {
        engine.dispose();
        return;
      }

      engineRef.current = engine;
      lastEnginePageRef.current = initialGeometry.plan.activePage;
      engine.layout(initialGeometry.box.width, initialGeometry.box.height, initialGeometry.dpr, initialGeometry.plan.mode);
      appliedGeometryRef.current = initialGeometry;
      setAppliedGeometry(initialGeometry);
      setReady(true);
      callbacksRef.current.onPresentationApplied(initialGeometry.plan);
      callbacksRef.current.onReady(true);
      callbacksRef.current.onNavigationReady({
        next: () => engine?.next(),
        previous: () => engine?.previous(),
        closeBook: () => engine?.closeBook(),
        canTurn: (direction) => engine?.canTurn(direction === 'next' ? 1 : -1) ?? false,
        isSettled: () => engine?.isSettled() ?? false,
      });
    };

    void boot().catch((error: unknown) => {
      if (cancelled || isAbortError(error)) return;
      console.error('[mushaf-fold] Integrated surface unavailable; keeping native reader visible.', error);
      callbacksRef.current.onUnavailable('surface-error');
    });

    return () => {
      cancelled = true;
      controller.abort();
      callbacksRef.current.onReady(false);
      callbacksRef.current.onNavigationReady(null);
      engine?.dispose();
      provider?.dispose();
      engineRef.current = null;
      providerRef.current = null;
      boardCanvasRef.current = null;
      currentSurfaceGeometryRef.current = null;
      readyPageIdsRef.current = new Set();
      appliedGeometryRef.current = null;
      pendingCommitRef.current = null;
      setReady(false);
    };
  }, [coverEnabled, eventRootRef]);

  /* Keep the displayed page surfaces and page mapping on one revision. The
     visible pair commits together after the engine settles; turn-neighbour
     surfaces are warmed afterward and cannot be used until their textures have
     been refreshed for this exact geometry/theme revision. */
  useEffect(() => {
    const provider = providerRef.current;
    const engine = engineRef.current;
    if (!ready || !provider || !engine) return undefined;
    const controller = new AbortController();
    let raf = 0;
    const target = geometry;
    const pages = pageWindow(target.plan);
    const visiblePages = initialPageSet(target.plan);
    const visibleSet = new Set(visiblePages);
    const visibleKeys = visiblePages.map((pageId) => keyForGeometry(provider, pageId, target));
    const warmPages = pages.filter((pageId) => !visibleSet.has(pageId));
    const warmKeys = warmPages.map((pageId) => keyForGeometry(provider, pageId, target));

    void Promise.all(visibleKeys.map((key) => provider.prepare(key, controller.signal)))
      .then(() => {
        const waitUntilSettled = () => {
          if (controller.signal.aborted) return;
          if (!engine.isSettled()) {
            raf = requestAnimationFrame(waitUntilSettled);
            return;
          }
          const latest = latestGeometryRef.current;
          if (!latest || latest.surfaceKey !== target.surfaceKey) return;
          const applied = appliedGeometryRef.current;
          const modeChanged = Boolean(applied && applied.plan.mode !== target.plan.mode);
          const layoutChanged = !applied || applied.layoutKey !== target.layoutKey;
          const pageChanged = lastEnginePageRef.current !== target.plan.activePage;
          queuePresentationCommit({
            geometry: target,
            pages: visiblePages,
            applyLayout: layoutChanged || modeChanged,
            refreshSurfaces: true,
            setPage: pageChanged,
          });

          if (warmKeys.length > 0) {
            void Promise.all(warmKeys.map((key) => provider.prepare(key, controller.signal)))
              .then(() => {
                const refreshWarmPages = () => {
                  if (controller.signal.aborted) return;
                  const latestGeometry = latestGeometryRef.current;
                  if (!latestGeometry || latestGeometry.surfaceKey !== target.surfaceKey) return;
                  if (appliedGeometryRef.current?.surfaceKey !== target.surfaceKey || !engine.isSettled()) {
                    raf = requestAnimationFrame(refreshWarmPages);
                    return;
                  }
                  readyPageIdsRef.current = new Set([...visiblePages, ...warmPages]);
                  engine.refreshPages(warmPages);
                };
                refreshWarmPages();
              })
              .catch((error: unknown) => {
                if (controller.signal.aborted || isAbortError(error)) return;
                console.error('[mushaf-fold] Neighboring page preparation failed; keeping the native reader available.', error);
                callbacksRef.current.onUnavailable('surface-error');
              });
          }
        };
        waitUntilSettled();
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        console.error('[mushaf-fold] Visible page preparation failed; reverting to native reader.', error);
        callbacksRef.current.onUnavailable('surface-error');
      });

    return () => {
      controller.abort();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [geometry.surfaceKey, ready]);

  const hostStyle = renderedGeometry.box;
  return (
    <>
      <div
        ref={hostRef}
        className="mushaf-fold-host"
        data-mushaf-fold-mode={renderedGeometry.plan.mode}
        data-mushaf-fold-ready={ready ? 'true' : 'false'}
        data-mushaf-fold-layout-revision={renderedGeometry.layoutKey}
        data-mushaf-fold-surface-revision={currentSurfaceGeometryRef.current?.surfaceKey ?? ''}
        data-mushaf-fold-dpr={renderedGeometry.dpr}
        style={{
          left: hostStyle.left,
          top: hostStyle.top,
          width: hostStyle.width,
          height: hostStyle.height,
          transform: pendingResizeTransform,
          transformOrigin: '0 0',
          willChange: pendingResizeTransform ? 'transform' : undefined,
        }}
      >
        <canvas ref={canvasRef} className="mushaf-fold-canvas" aria-hidden="true" />
      </div>
      {typeof document !== 'undefined' && createPortal(
        <SurfaceStage
          ref={stageRef}
          theme={theme}
          highlightedVerseKey={highlightedVerseKey}
          selectedVerseKey={selectedVerseKey}
          playingVerseKey={playingVerseKey}
        />,
        document.body,
      )}
    </>
  );
}
