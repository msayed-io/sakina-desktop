import { useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { MushafSpreadPlan } from '@/services/MushafSpreadPlanner';
import type { MushafPageTheme } from '@/components/MushafPageRenderer';
import type { SurfaceProvider } from '@/mushaf-surface/surfaceProvider';
import SurfaceStage, { type SurfaceStageHandle } from '@/mushaf-surface/SurfaceStage';
import { publicAssetUrl } from '@/utils/publicAssetUrl';
import '@/mushaf-engine/mushaf-fold.css';

const PAGE_COUNT = 604;
const COVER_ART = publicAssetUrl('images/mushaf/cover-medallion.png');
const HEADER_FRAME = publicAssetUrl('images/quran/surah-header-frame.webp');

interface FoldApi {
  setPage: (pageId: number) => void;
  next: () => void;
  previous: () => void;
  closeBook: () => void;
  canTurn: (dir: 1 | -1) => boolean;
  refreshPages: (keys: number[]) => void;
  layout: (width: number, height: number, dpr: number) => void;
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
}

function pageWindow(plan: MushafSpreadPlan): number[] {
  const center = plan.mode === 'spread' ? plan.anchorPage : plan.activePage;
  const radius = plan.mode === 'spread' ? 4 : 2;
  const start = Math.max(1, center - radius);
  const end = Math.min(PAGE_COUNT, center + radius);
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

function hostBox(plan: MushafSpreadPlan) {
  if (plan.mode === 'single') {
    const slot = plan.slots[0];
    return { left: slot.left, top: slot.top, width: plan.pageWidth, height: plan.pageHeight };
  }
  const left = Math.min(...plan.slots.map((slot) => slot.left));
  const right = Math.max(...plan.slots.map((slot) => slot.left + slot.width));
  const plannedGutter = Math.max(0, right - left - plan.pageWidth * 2);
  // The planner's reserved gutter becomes the physical hinge: center the two
  // undistorted leaves on its midpoint, but do not add that width to the engine
  // canvas (its surface geometry is exactly two page widths).
  const center = left + plan.pageWidth + plannedGutter / 2;
  return {
    left: center - plan.pageWidth,
    top: Math.min(...plan.slots.map((slot) => slot.top)),
    width: plan.pageWidth * 2,
    height: plan.pageHeight,
  };
}

export default function MushafFoldSurface({
  plan,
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
}: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<SurfaceStageHandle | null>(null);
  const engineRef = useRef<FoldApi | null>(null);
  const providerRef = useRef<SurfaceProvider | null>(null);
  const boardCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const latestPlanRef = useRef(plan);
  const lastEnginePageRef = useRef(plan.activePage);
  const visualKeyRef = useRef('');
  const lastVisualKeyRef = useRef('');
  const themeRef = useRef(theme);
  const themeRevisionRef = useRef(themeRevision);
  const pageBackgroundRef = useRef(pageBackground);
  const coverTokensRef = useRef(coverTokens);
  const callbacksRef = useRef({ onSettledPage, onUnavailable, onReady, onNavigationReady });
  const [ready, setReady] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0, dpr: 1 });

  latestPlanRef.current = plan;
  themeRef.current = theme;
  themeRevisionRef.current = themeRevision;
  pageBackgroundRef.current = pageBackground;
  coverTokensRef.current = coverTokens;
  callbacksRef.current = { onSettledPage, onUnavailable, onReady, onNavigationReady };
  const mode = plan.mode === 'spread' ? 'spread' : 'single';
  const box = useMemo(() => hostBox(plan), [plan]);
  const visualKey = JSON.stringify([
    themeRevision,
    pageBackground,
    highlightedVerseKey,
    selectedVerseKey,
    playingVerseKey,
  ]);
  visualKeyRef.current = visualKey;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const measure = () => {
      const rect = host.getBoundingClientRect();
      const next = {
        width: rect.width,
        height: rect.height,
        dpr: Math.min(window.devicePixelRatio || 1, 3),
      };
      setSize((current) => (
        current.width === next.width && current.height === next.height && current.dpr === next.dpr
          ? current
          : next
      ));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [box.height, box.left, box.top, box.width]);

  /* Prepare native renderer surfaces before WebGL can draw or accept a turn. */
  useEffect(() => {
    if (!size.width || !size.height || !canvasRef.current || !hostRef.current || engineRef.current) return undefined;
    let cancelled = false;
    const controller = new AbortController();
    let provider: SurfaceProvider | null = null;
    let engine: FoldApi | null = null;

    const boot = async () => {
      const [{ createFoldEngine }, { createSurfaceProvider }] = await Promise.all([
        import('@/mushaf-engine/engine'),
        import('@/mushaf-surface/surfaceProvider'),
      ]);
      if (cancelled) return;
      const stage = stageRef.current;
      const host = hostRef.current;
      const eventRoot = eventRootRef.current;
      if (!stage || !host || !eventRoot || !canvasRef.current) throw new Error('reader-host-not-ready');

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

      const activePlan = latestPlanRef.current;
      const scale = size.dpr;
      const pageWidth = activePlan.pageWidth;
      const pageHeight = activePlan.pageHeight;
      provider = createSurfaceProvider({
        stage: {
          acquire: (pageId, width, height, signal) => stage.acquire(pageId, width, height, signal),
        },
        background: () => pageBackgroundRef.current,
        paperStops: () => themeRef.current.paperStops,
        paperFiber: () => themeRef.current.paperFiber,
        paperEdge: () => themeRef.current.paperEdge,
        images: () => ({ 'surah-header-frame.webp': HEADER_FRAME }),
        themeRevision: () => themeRevisionRef.current,
        visualRevision: () => visualKeyRef.current,
        fontRevision: (pageId) => `qcf-v2:${pageId}`,
        maxEntries: 10,
      });
      providerRef.current = provider;
      const keyFor = (pageId: number) => provider?.keyFor(pageId, pageWidth, pageHeight, scale);
      const surfaceFor = (pageId: number) => {
        if (pageId === 0) return boardCanvas;
        const key = keyFor(pageId);
        return key ? provider?.getPrepared(key)?.canvas ?? null : null;
      };
      const pages = pageWindow(activePlan);
      await Promise.all(pages.map((pageId) => {
        const key = keyFor(pageId);
        if (!key || !provider) throw new Error('surface-key-unavailable');
        return provider.prepare(key, controller.signal);
      }));
      if (cancelled || !canvasRef.current || !hostRef.current) return;

      const withCover = coverEnabled && activePlan.mode === 'spread';
      engine = await createFoldEngine({
        canvas: canvasRef.current,
        hit: hostRef.current,
        eventRoot,
        mode: activePlan.mode,
        pageCount: PAGE_COUNT,
        primaryPage: activePlan.activePage,
        withCover,
        // Match the reference reader's initial 1–2 spread while retaining the
        // physical cover leaf in the engine's page stack.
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
      });
      if (cancelled) {
        engine.dispose();
        return;
      }

      engineRef.current = engine;
      lastEnginePageRef.current = activePlan.activePage;
      engine.layout(hostRef.current.getBoundingClientRect().width, hostRef.current.getBoundingClientRect().height, scale);
      lastVisualKeyRef.current = visualKeyRef.current;
      setReady(true);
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
      if (cancelled || (error instanceof DOMException && error.name === 'AbortError')) return;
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
      setReady(false);
    };
  }, [coverEnabled, eventRootRef, mode, size.dpr, size.height, size.width, box.height, box.width]);

  /* Page jumps and audio navigation remain reader-owned; physical turns only
     commit back after the spring has settled. */
  useEffect(() => {
    const engine = engineRef.current;
    const provider = providerRef.current;
    if (!ready || !engine || !provider || lastEnginePageRef.current === plan.activePage) return undefined;
    const controller = new AbortController();
    const activePlan = latestPlanRef.current;
    const pages = pageWindow(activePlan);
    const keys = pages.map((pageId) => provider.keyFor(pageId, activePlan.pageWidth, activePlan.pageHeight, size.dpr));
    void Promise.all(keys.map((key) => provider.prepare(key, controller.signal)))
      .then(() => {
        if (controller.signal.aborted) return;
        engine.setPage(plan.activePage);
        lastEnginePageRef.current = plan.activePage;
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) return;
        console.error('[mushaf-fold] Target page preparation failed; reverting to native reader.', error);
        callbacksRef.current.onUnavailable('surface-error');
      });
    return () => controller.abort();
  }, [plan.activePage, plan.pageHeight, plan.pageWidth, ready, size.dpr]);

  /* Keep verse selection, recitation highlighting, and theme changes on the
     textured pages without restarting the engine or disturbing a live turn. */
  useEffect(() => {
    const provider = providerRef.current;
    const engine = engineRef.current;
    if (!ready || !provider || !engine) return undefined;
    const controller = new AbortController();
    let raf = 0;
    const activePlan = latestPlanRef.current;
    const pages = pageWindow(activePlan);
    const changedVisuals = lastVisualKeyRef.current !== visualKeyRef.current;
    if (changedVisuals) {
      provider.invalidate(pages);
      const board = boardCanvasRef.current;
      const context = board?.getContext('2d');
      if (board && context) {
        context.fillStyle = coverTokensRef.current.lining;
        context.fillRect(0, 0, board.width, board.height);
      }
    }
    const keys = pages.map((pageId) => provider.keyFor(pageId, activePlan.pageWidth, activePlan.pageHeight, size.dpr));
    void Promise.all(keys.map((key) => provider.prepare(key, controller.signal)))
      .then(() => {
        if (controller.signal.aborted) return;
        const refreshWhenSettled = () => {
          if (controller.signal.aborted) return;
          if (!engine.isSettled()) {
            raf = requestAnimationFrame(refreshWhenSettled);
            return;
          }
          if (changedVisuals) engine.refreshPages([...pages, 0, -1, -2]);
          else engine.draw();
          lastVisualKeyRef.current = visualKeyRef.current;
        };
        refreshWhenSettled();
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) return;
        console.error('[mushaf-fold] Page refresh failed; reverting to native reader.', error);
        callbacksRef.current.onUnavailable('surface-error');
      });
    return () => {
      controller.abort();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [plan.key, plan.mode, plan.pageWidth, plan.pageHeight, ready, size.dpr, visualKey]);

  const modeName = mode;
  return (
    <div
      ref={hostRef}
      className="mushaf-fold-host"
      data-mushaf-fold-mode={modeName}
      data-mushaf-fold-ready={ready ? 'true' : 'false'}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
    >
      <canvas ref={canvasRef} className="mushaf-fold-canvas" aria-hidden="true" />
      <SurfaceStage
        ref={stageRef}
        theme={theme}
        highlightedVerseKey={highlightedVerseKey}
        selectedVerseKey={selectedVerseKey}
        playingVerseKey={playingVerseKey}
      />
    </div>
  );
}
