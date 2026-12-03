/**
 * `NativeSurfaceProvider` — the boundary between the reader's own renderer and
 * the transplanted fold engine.
 *
 * Contract (see `native-surface-contract.d.ts` in the hand-off pack):
 *   • page ids are the reader's real ids (1…604) plus the structural slots
 *     -1 cover, -2 lining, 0 board, which never enter progress/search/bookmarks;
 *   • a surface carries the reader's page at the reader's layout, sampled at a
 *     requested density — never re-laid out, never re-typeset;
 *   • preparation is asynchronous and cancellable, and a stale revision is
 *     rejected rather than drawn;
 *   • `getPrepared` is a synchronous lookup; a miss is an error, never a blank
 *     page.
 */
import { applyFaces, emitPageSvg, rasterizePage } from './emitPage';
import { buildFontCss } from './fonts';
import type { SurfaceStageLease } from './SurfaceStage';

export type NativePageId = number;
export type OmittedBorderEdge = 'left' | 'right' | null;

export interface SurfaceStage {
  /**
   * Mounts the reader's own page renderer for `pageId` in a hidden staging box
   * of exactly `cssWidth × cssHeight` CSS px, waits for its fonts and layout,
   * and returns the mounted page element. Rejects on abort.
   */
  acquire(pageId: NativePageId, cssWidth: number, cssHeight: number, signal: AbortSignal): Promise<SurfaceStageLease>;
}

export interface SurfaceKey {
  pageId: NativePageId;
  width: number;
  height: number;
  scale: number;
  themeRevision: string;
  fontRevision: string;
  visualRevision: string;
  omittedBorderEdge: OmittedBorderEdge;
}

export interface PreparedSurface {
  key: SurfaceKey;
  canvas: HTMLCanvasElement;
  /** CSS size of the native page box the surface was sampled from. */
  cssWidth: number;
  cssHeight: number;
  release: () => void;
}

export interface SurfaceProvider {
  prepare(key: SurfaceKey, signal: AbortSignal): Promise<PreparedSurface>;
  getPrepared(key: SurfaceKey): PreparedSurface | undefined;
  /** Cheap identity for callers that need a stable cache key. */
  keyFor(pageId: NativePageId, cssWidth: number, cssHeight: number, scale: number, omittedBorderEdge?: OmittedBorderEdge): SurfaceKey;
  invalidate(pages?: NativePageId[]): void;
  dispose(): void;
}

const keyOf = (k: SurfaceKey) =>
  `${k.pageId}|${k.width.toFixed(2)}|${k.height.toFixed(2)}|${k.scale.toFixed(2)}|${k.themeRevision}|${k.fontRevision}|${k.visualRevision}|${k.omittedBorderEdge ?? 'none'}`;

export interface ProviderOptions {
  stage: SurfaceStage;
  /** Page background colour of the active reader theme. */
  background: () => string;
  /** Paper material sampled by the SVG-to-canvas adapter. */
  paperStops: () => readonly [string, string, string];
  paperFiber: () => string;
  paperEdge: () => string;
  /** Assets to inline, keyed by a substring of their `src`. */
  images: () => Record<string, string>;
  themeRevision: () => string;
  visualRevision: () => string;
  fontRevision: (pageId: NativePageId) => string;
  omittedBorderEdge?: (pageId: NativePageId) => OmittedBorderEdge;
  /** Reject a completed capture if its layout/theme snapshot is no longer current. */
  isCurrentKey?: (key: SurfaceKey) => boolean;
  /** Cap on retained surfaces (each one is a page-sized canvas). */
  maxEntries?: number;
  baseUrl?: string;
}

export function createSurfaceProvider(options: ProviderOptions): SurfaceProvider {
  const store = new Map<string, PreparedSurface>();
  const pending = new Map<string, { promise: Promise<PreparedSurface>; signal: AbortSignal }>();
  const maxEntries = options.maxEntries ?? 6;

  const keyFor = (pageId: NativePageId, cssWidth: number, cssHeight: number, scale: number, omittedBorderEdge?: OmittedBorderEdge): SurfaceKey => ({
    pageId,
    width: cssWidth,
    height: cssHeight,
    scale,
    themeRevision: options.themeRevision(),
    fontRevision: options.fontRevision(pageId),
    visualRevision: options.visualRevision(),
    omittedBorderEdge: omittedBorderEdge === undefined
      ? options.omittedBorderEdge?.(pageId) ?? null
      : omittedBorderEdge,
  });

  const evict = () => {
    while (store.size > maxEntries) {
      const oldest = store.keys().next();
      if (oldest.done) break;
      const entry = store.get(oldest.value);
      store.delete(oldest.value);
      entry?.release();
    }
  };

  const prepare = async (key: SurfaceKey, signal: AbortSignal): Promise<PreparedSurface> => {
    const id = keyOf(key);
    const cached = store.get(id);
    if (cached) return cached;
    const inFlight = pending.get(id);
    if (inFlight && !inFlight.signal.aborted) return inFlight.promise;
    if (inFlight) pending.delete(id);

    const job = (async () => {
      let lease: SurfaceStageLease | null = null;
      try {
        lease = await options.stage.acquire(key.pageId, key.width, key.height, signal);
        if (signal.aborted) throw new DOMException('aborted', 'AbortError');
        const emitted = emitPageSvg(lease.element, {
          scale: key.scale,
          background: options.background(),
          paperStops: options.paperStops(),
          paperFiber: options.paperFiber(),
          paperEdge: options.paperEdge(),
          omitBorderEdge: key.omittedBorderEdge,
          images: options.images(),
        });
        if (!emitted.stats.textRuns) throw new Error('surface-empty-page');
        const fontCss = await buildFontCss(emitted.faces, options.baseUrl ?? '');
        if (signal.aborted) throw new DOMException('aborted', 'AbortError');
        const canvas = await rasterizePage(applyFaces(emitted.svg, fontCss), emitted.width, emitted.height, key.scale, signal);
        if (signal.aborted) {
          canvas.width = 1;
          canvas.height = 1;
          throw new DOMException('aborted', 'AbortError');
        }
        if (options.isCurrentKey && !options.isCurrentKey(key)) {
          canvas.width = 1;
          canvas.height = 1;
          throw new DOMException('stale-surface-revision', 'AbortError');
        }
        const surface: PreparedSurface = {
          key,
          canvas,
          cssWidth: emitted.width,
          cssHeight: emitted.height,
          release: () => {
            // Only adapter-owned resources are freed; the reader's live DOM is
            // never touched, and the engine's texture owns its own copy.
            canvas.width = 1;
            canvas.height = 1;
          },
        };
        store.set(id, surface);
        evict();
        return surface;
      } finally {
        lease?.release();
      }
    })();

    const pendingEntry = { promise: job, signal };
    pending.set(id, pendingEntry);
    try {
      return await job;
    } finally {
      if (pending.get(id) === pendingEntry) pending.delete(id);
    }
  };

  return {
    prepare,
    keyFor,
    getPrepared: (key) => store.get(keyOf(key)),
    invalidate: (pages) => {
      for (const [id, surface] of [...store.entries()]) {
        if (!pages || pages.includes(surface.key.pageId)) {
          store.delete(id);
          surface.release();
        }
      }
    },
    dispose: () => {
      store.forEach((s) => s.release());
      store.clear();
      pending.clear();
    },
  };
}
