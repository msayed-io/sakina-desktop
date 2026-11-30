/**
 * Public façade of the transplanted fold engine.
 *
 * Owns the GPU resources, the leaf model, the springs and the scoped listeners.
 * It knows nothing about the reader beyond the four things the contract allows:
 * page ids, surfaces, a host rectangle and the app's theme tokens.
 */
import { createState, type EngineHost, type EngineTheme, type PageKey } from './state';
import { createPipeline } from './pipeline';
import { createTextureCache } from './textures';
import { createRenderer } from './renderer';
import { createBook, type BookHost } from './book';
import { createMotion } from './motion';
import { bindCoverPainter, paintCover, setCoverArtwork } from './cover-painter';
import { COVER_ART, coverPixels, makeCoverStamp } from './cover-resources';

export interface FoldEngineOptions {
  canvas: HTMLCanvasElement;
  hit: HTMLElement;
  /** Hidden staging box used to measure the reader's own page layout. */
  mode: 'spread' | 'single';
  pageCount: number;
  primaryPage: number;
  withCover: boolean;
  /** Surface lookup (synchronous; must be prepared before a turn starts). */
  surfaceFor: (pageId: PageKey) => HTMLCanvasElement | null;
  theme: () => EngineTheme;
  onSpread?: (info: { left: number | null; right: number | null; coverOpen: number }) => void;
  onFail?: (reason: 'context-lost' | 'surface-error' | 'unsupported') => void;
  reducedMotion?: boolean;
  coverArtworkUrl: string;
}

export interface FoldEngine {
  setPage: (pageId: number) => void;
  next: (speed?: number) => void;
  previous: (speed?: number) => void;
  closeBook: () => void;
  layout: (width: number, height: number, dpr: number) => void;
  draw: () => void;
  stats: () => { textures: { entries: number; bytes: number }; leaves: number; rest: number };
  dispose: () => void;
}

export async function createFoldEngine(options: FoldEngineOptions): Promise<FoldEngine> {
  const pipe = createPipeline(options.canvas);
  const st = createState(
    {
      canvas: options.canvas,
      hit: options.hit,
      paint: () => null,
      coverPixels: () => [1, 1],
      theme: options.theme,
      onSpread: options.onSpread,
      onFail: options.onFail,
      reducedMotion: options.reducedMotion,
    } as EngineHost,
    pipe.gl,
    pipe.G2,
    { pw: 170, ph: 277.5 },
  );

  /* ---- cover artwork: the approved medallion, unmodified ---- */
  const coverArt = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = 'sync';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('cover-art-missing'));
    img.src = options.coverArtworkUrl;
  });

  const textures = createTextureCache(pipe, {
    canvas: options.canvas,
    hit: options.hit,
    paint: (key: PageKey) => {
      if (key === -1 || key === -2) return paintCover(key);
      return options.surfaceFor(key);
    },
    coverPixels: (key: PageKey) => coverPixels(st, pipe.gl, pipe.G2, key),
    theme: options.theme,
    releaseSurface: (key: PageKey) => options.surfaceFor(key),
  } as EngineHost);

  bindCoverPainter({
    theme: options.theme,
    coverPixels: (no: PageKey) => coverPixels(st, pipe.gl, pipe.G2, no),
  });
  setCoverArtwork(
    coverArt,
    makeCoverStamp(coverArt, options.theme().stamp),
  );
  void COVER_ART;

  const renderer = createRenderer(st, pipe, textures);

  const book = createBook(st, {
    host: {
      pageCount: options.pageCount,
      mode: options.mode,
      withCover: options.withCover,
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

  st.primary = options.primaryPage;
  book.build();

  const motion = createMotion({
    st,
    book,
    draw: renderer.draw,
    onSettle: () => {
      st.host.onSpread?.({
        left: st.dbl ? st.L[st.fl]?.b ?? null : st.L[st.fl]?.f ?? null,
        right: st.dbl ? st.L[st.fl + 1]?.f ?? null : st.L[st.fl]?.f ?? null,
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
    layout: (width, height, dpr) => {
      st.W = width;
      st.H = height;
      book.layout({ width, height, dpr });
      renderer.draw();
    },
    draw: renderer.draw,
    stats: () => ({ textures: textures.stats(), leaves: st.L.length, rest: st.fl }),
    dispose: () => {
      options.canvas.removeEventListener('webglcontextlost', onContextLost);
      motion.dispose();
      textures.drop();
      pipe.dispose();
    },
  };
}
