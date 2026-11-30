/**
 * Flag-gated fold surface.
 *
 * This component is the ONLY place the reader meets the transplanted engine.
 * It is never mounted unless `isMushafFoldEnabled()` is true (default off), and
 * the engine, the surface provider and the cover painter are all dynamically
 * imported so a disabled flag costs nothing at runtime.
 *
 * Responsibilities, and nothing else:
 *   • keep the reader's page renderer alive as a hidden staging box (the source
 *     of truth for layout and text);
 *   • prepare the surfaces the next turn needs BEFORE the turn can start;
 *   • own the canvas and the engine lifecycle;
 *   • report the settled spread back to the reader so the reader commits its
 *     own navigation (the engine never writes reading state).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MushafSpreadPlan } from '@/services/MushafSpreadPlanner';
import type { MushafPageTheme } from '@/components/MushafPageRenderer';
import SurfaceStage, { type SurfaceStageHandle } from '@/mushaf-surface/SurfaceStage';
import { publicAssetUrl } from '@/utils/publicAssetUrl';
import '@/mushaf-engine/mushaf-fold.css';

export const NATIVE_RATIO = 17 / 27.75;
const PAGE_COUNT = 604;

interface Props {
  plan: MushafSpreadPlan;
  theme: MushafPageTheme;
  /** Reader-owned palette, so the cover uses the app's tokens, not the donor's. */
  coverTokens: { dark: boolean; board: [number, number, number]; stamp: [number, number, number]; lining: string };
  onSettledPage: (pageId: number) => void;
  onUnavailable: (reason: 'context-lost' | 'surface-error' | 'unsupported') => void;
}

interface FoldApi {
  setPage: (page: number) => void;
  next: () => void;
  previous: () => void;
  dispose: () => void;
}

export default function MushafFoldSurface({ plan, theme, coverTokens, onSettledPage, onUnavailable }: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<SurfaceStageHandle | null>(null);
  const engineRef = useRef<FoldApi | null>(null);
  const [ready, setReady] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0, dpr: 1 });

  const mode = plan.mode === 'spread' ? 'spread' : 'single';

  const pageBox = useMemo(() => {
    if (!size.width || !size.height) return { pw: 0, ph: 0 };
    const pw = mode === 'spread'
      ? Math.min(size.width / 2, size.height * NATIVE_RATIO)
      : Math.min(size.width, size.height * NATIVE_RATIO);
    return { pw, ph: pw / NATIVE_RATIO };
  }, [mode, size.width, size.height]);

  /* ---- host rectangle, measured once per resize ---- */
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return undefined;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setSize({ width: rect.width, height: rect.height, dpr: Math.min(window.devicePixelRatio || 1, 3) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /* ---- engine bootstrap ---- */
  useEffect(() => {
    if (!pageBox.pw || !canvasRef.current || !hostRef.current || engineRef.current) return undefined;
    let cancelled = false;
    let dispose: (() => void) | undefined;

    (async () => {
      const [{ createFoldEngine }, { createSurfaceProvider }] = await Promise.all([
        import('@/mushaf-engine/engine'),
        import('@/mushaf-surface/surfaceProvider'),
      ]);
      if (cancelled || !canvasRef.current || !hostRef.current) return;

      const stage = stageRef.current;
      if (!stage) return;

      const boardCanvas = document.createElement('canvas');
      boardCanvas.width = 64;
      boardCanvas.height = 104;
      const bctx = boardCanvas.getContext('2d');
      if (bctx) {
        bctx.fillStyle = coverTokens.lining;
        bctx.fillRect(0, 0, 64, 104);
      }

      const provider = createSurfaceProvider({
        stage: {
          acquire: (pageId, w, h, signal) => stage.acquire(pageId, w, h, signal),
          release: (pageId) => stage.release(pageId),
        },
        background: () => (coverTokens.dark ? '#181412' : '#f7f2ea'),
        images: () => ({ 'surah-header-frame.webp': '' }),
        themeRevision: () => (coverTokens.dark ? 'dark' : 'light'),
        fontRevision: () => 'qcf-v2',
        maxEntries: 6,
      });

      const scale = size.dpr;
      const keyFor = (page: number) => provider.keyFor(page, pageBox.pw, pageBox.ph, scale);

      const surfaceFor = (key: number) => {
        if (key === 0) return boardCanvas;
        const prepared = provider.getPrepared(keyFor(key));
        return prepared?.canvas ?? null;
      };

      const engine = await createFoldEngine({
        canvas: canvasRef.current,
        hit: hostRef.current,
        mode,
        pageCount: PAGE_COUNT,
        primaryPage: plan.activePage,
        withCover: false,
        surfaceFor,
        theme: () => coverTokens,
        onSpread: (info) => {
          const next = info.right ?? info.left;
          if (next && next > 0) onSettledPage(next);
        },
        onFail: onUnavailable,
        coverArtworkUrl: publicAssetUrl('images/mushaf/cover-medallion.png'),
      });
      if (cancelled) {
        engine.dispose();
        return;
      }
      engineRef.current = engine as FoldApi;
      engine.layout(hostRef.current.clientWidth, hostRef.current.clientHeight, scale);
      setReady(true);
      dispose = () => {
        engine.dispose();
        provider.dispose();
      };
    })();

    return () => {
      cancelled = true;
      dispose?.();
      engineRef.current = null;
    };
  }, [coverTokens, mode, onSettledPage, onUnavailable, pageBox.ph, pageBox.pw, plan.activePage, size.dpr]);

  /* ---- follow the reader's page ---- */
  useEffect(() => {
    if (!ready) return;
    engineRef.current?.setPage(plan.activePage);
  }, [plan.activePage, ready]);

  const turn = useCallback((dir: 1 | -1) => {
    if (dir > 0) engineRef.current?.next();
    else engineRef.current?.previous();
  }, []);

  return (
    <div
      ref={hostRef}
      className="mushaf-fold-host"
      data-mushaf-fold-mode={mode}
      data-mushaf-fold-ready={ready ? 'true' : 'false'}
    >
      <canvas ref={canvasRef} className="mushaf-fold-canvas" aria-hidden="true" />
      <SurfaceStage ref={stageRef} theme={theme} />
      {/* Gesture forwarding only; never a click-eating layer over the page. */}
      <div
        className="absolute inset-0"
        style={{ pointerEvents: 'none' }}
        data-mushaf-fold-turns="0"
        onPointerUp={() => undefined}
      />
      <span className="sr-only" aria-live="polite">
        {ready ? 'محرك الطي جاهز' : ''}
      </span>
      <button
        type="button"
        className="sr-only"
        onClick={() => turn(-1)}
        aria-label="الصفحة السابقة"
      />
      <button
        type="button"
        className="sr-only"
        onClick={() => turn(1)}
        aria-label="الصفحة التالية"
      />
    </div>
  );
}
