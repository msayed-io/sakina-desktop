/**
 * Public façade of the transplanted fold engine.
 * Page content remains owned by the reader adapter; this module owns only the
 * WebGL book, its physics, and the adapter callbacks.
 */
import { createState, type EngineHost, type EngineTheme, type PageKey } from './state';
import { createPipeline } from './pipeline';
import { createTextureCache } from './textures';
import { createRenderer } from './renderer';
import { createBook, type BookHost } from './book';
import { createMotion } from './motion';
import { bindCoverPainter, paintCover, setCoverArtwork } from './cover-painter';
import { coverPixels, makeCoverStamp } from './cover-resources';

export interface FoldEngineOptions {
  canvas: HTMLCanvasElement;
  /** Exact reader page-pair hit box. */
  hit: HTMLElement;
  /** Reader viewport; pointer events from native page content bubble here. */
  eventRoot: HTMLElement;
  mode: 'spread' | 'single';
  pageCount: number;
  primaryPage: number;
  withCover: boolean;
  coverInitiallyClosed: boolean;
  /** Surface lookup is synchronous; a turn is refused until its pages are ready. */
  surfaceFor: (pageId: PageKey) => HTMLCanvasElement | null;
  theme: () => EngineTheme;
  /** Called only when a physical turn has completely settled. */
  onSpread?: (info: { left: number | null; right: number | null; coverOpen: number }) => void;
  onFail?: (reason: 'context-lost' | 'surface-error' | 'unsupported') => void;
  reducedMotion?: boolean;
  coverArtworkUrl: string;
  /** Optional preload started while the reader's page surfaces are prepared. */
  coverArtwork?: Promise<HTMLImageElement | null>;
}

export interface FoldEngine {
  setPage: (pageId: number) => void;
  next: (speed?: number) => void;
  previous: (speed?: number) => void;
  closeBook: () => void;
  canTurn: (dir: 1 | -1) => boolean;
  refreshPages: (keys: PageKey[]) => void;
  layout: (width: number, height: number, dpr: number, mode?: 'spread' | 'single') => void;
  draw: () => void;
  isSettled: () => boolean;
  stats: () => { textures: { entries: number; bytes: number }; leaves: number; rest: number };
  dispose: () => void;
}

export async function createFoldEngine(options: FoldEngineOptions): Promise<FoldEngine> {
  const pipe = createPipeline(options.canvas);
  const engineHost: EngineHost = {
    canvas: options.canvas,
    hit: options.hit,
    eventRoot: options.eventRoot,
    paint: () => null,
    coverPixels: () => [1, 1],
    theme: options.theme,
    onFail: options.onFail,
    reducedMotion: options.reducedMotion,
  };
  const st = createState(engineHost, pipe.gl, pipe.G2, { pw: 170, ph: 277.5 });
  st.dbl = options.mode === 'spread';
  st.primary = Math.max(1, Math.min(options.pageCount, options.primaryPage));

  /* Cover artwork is not merely stored: its decoded image seeds the painter
     before the initial engine build can request either cover surface. */
  if (options.withCover) {
    const coverArt = options.coverArtwork
      ? await options.coverArtwork
      : await new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.decoding = 'sync';
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error('cover-art-missing'));
          img.src = options.coverArtworkUrl;
        });
    if (!coverArt) throw new Error('cover-art-missing');
    bindCoverPainter({
      theme: options.theme,
      coverPixels: (key: PageKey) => coverPixels(st, pipe.gl, pipe.G2, key),
    });
    setCoverArtwork(coverArt, makeCoverStamp(coverArt, options.theme().stamp));
  }

  const textures = createTextureCache(pipe, {
    ...engineHost,
    paint: (key: PageKey) => (key === -1 || key === -2 ? paintCover(key) : options.surfaceFor(key)),
    coverPixels: (key: PageKey) => coverPixels(st, pipe.gl, pipe.G2, key),
    releaseSurface: () => undefined,
  });
  const renderer = createRenderer(st, pipe, textures);

  const book = createBook(st, {
    host: {
      pageCount: options.pageCount,
      mode: options.mode,
      withCover: options.withCover,
      coverInitiallyClosed: options.coverInitiallyClosed,
      resolveFace: (index: number) => index,
    } as BookHost,
    onLayout: (size) => {
      options.canvas.width = size.deviceWidth;
      options.canvas.height = size.deviceHeight;
      options.canvas.style.width = `${size.cssWidth}px`;
      options.canvas.style.height = `${size.cssHeight}px`;
      options.canvas.style.left = `${size.left}px`;
      options.canvas.style.top = `${size.top}px`;
      renderer.layout({
        dpr: st.dpr,
        W: st.W,
        H: st.H,
        canvasCssWidth: size.cssWidth,
        canvasCssHeight: size.cssHeight,
        viewport: { x: 0, y: 0, w: size.deviceWidth, h: size.deviceHeight },
      });
    },
  });

  // Set the actual mode before building so the first leaf map includes its
  // cover/lining structure instead of silently building a flat no-cover book.
  book.build();

  const canTurn = (dir: 1 | -1): boolean => {
    const [lo, hi] = book.bounds();
    const k = dir > 0 ? (st.fl < hi ? st.fl : -1) : (st.fl > lo ? st.fl - 1 : -1);
    if (k < 0) return false;
    for (const index of [k - 1, k, k + 1]) {
      const leaf = st.L[index];
      if (!leaf) continue;
      for (const key of [book.pageForLeaf(index, 'f'), book.pageForLeaf(index, 'b')]) {
        if (key > 0 && key <= options.pageCount && !options.surfaceFor(key)) return false;
      }
    }
    return true;
  };

  const motion = createMotion({
    st,
    book,
    draw: renderer.draw,
    canTurn,
    onSettle: () => {
      const page = Math.max(1, Math.min(options.pageCount, st.primary));
      options.onSpread?.({
        left: st.dbl ? Math.min(options.pageCount, page + 1) : null,
        right: page,
        coverOpen: st.cov && st.L[0] ? Math.min(1, st.L[0].t) : 1,
      });
    },
    onFail: (reason) => options.onFail?.(reason),
  });

  const onContextLost = (event: Event) => {
    event.preventDefault();
    options.onFail?.('context-lost');
  };
  options.canvas.addEventListener('webglcontextlost', onContextLost, false);

  return {
    setPage: (pageId: number) => {
      st.primary = Math.max(1, Math.min(options.pageCount, pageId));
      book.build();
      renderer.draw();
    },
    next: (speed?: number) => motion.turn(1, speed),
    previous: (speed?: number) => motion.turn(-1, speed),
    closeBook: () => motion.closeBook(),
    canTurn,
    refreshPages: (keys: PageKey[]) => {
      textures.invalidate(keys);
      renderer.draw();
    },
    layout: (width, height, dpr, mode) => {
      st.W = width;
      st.H = height;
      book.layout({ width, height, dpr, mode });
      renderer.draw();
    },
    draw: renderer.draw,
    isSettled: motion.isSettled,
    stats: () => ({ textures: textures.stats(), leaves: st.L.length, rest: st.fl }),
    dispose: () => {
      options.canvas.removeEventListener('webglcontextlost', onContextLost);
      motion.dispose();
      textures.drop();
      pipe.dispose();
    },
  };
}
