/**
 * Leaf mapping and host layout — `donor/07-book-layout-reference.js`, adapted
 * at the documented integration boundary only.
 *
 * What is kept: the leaf/cover mapping (`cov`, `n`, `fl`, front/back faces),
 * the device-pixel grid, the headroom reserve, the density maths and the
 * framebuffer budget.
 *
 * What is replaced (the donor is an explicit *reference* here): the document
 * and viewport writes. The reader host owns the rectangle, the native page
 * ratio (17 / 27.75 em) and the DPR; nothing is written to `document.body`.
 */
import { clamp, smooth, type EngineState, type Leaf, type PageKey } from './state';

export const NATIVE_RATIO = 17 / 27.75;

export const SQ = 0.021;
export const TBD = 0.014;

export interface HostRect {
  width: number;
  height: number;
  dpr: number;
}

export interface BookHost {
  /** Total native pages in this mushaf (604). */
  pageCount: number;
  /** Spread (two leaves) or a single reading slot. */
  mode: 'spread' | 'single';
  /** Structural cover + lining slots are enabled in spread mode only. */
  withCover: boolean;
  /** Maps a leaf face to a native page id, or to a structural slot. */
  resolveFace: (index: number) => PageKey;
}

export interface BookApi {
  build: () => void;
  refresh: () => void;
  layout: (rect: HostRect) => void;
  canvasBounds: (expanded?: boolean) => void;
  desiredDensity: (rect: HostRect) => number;
  bounds: () => [number, number];
  pageForLeaf: (k: number, face: 'f' | 'b') => PageKey;
}

/** Page id → surface key. Out-of-range faces fall back to the structural board. */
export const BOARD_SLOT: PageKey = 0;

export function createBook(
  st: EngineState,
  opts: {
    host: BookHost;
    dprCap?: number;
    onLayout: (size: { cssWidth: number; cssHeight: number; deviceWidth: number; deviceHeight: number; left: number; top: number; gridWidthDev: number; headroom: number }) => void;
  },
): BookApi {
  const { host } = opts;
  let rect: HostRect = { width: 0, height: 0, dpr: 1 };
  let headroom = 0;

  const pageForLeaf = (k: number, face: 'f' | 'b'): PageKey => {
    if (st.dbl && st.cov) {
      if (k === 0) return face === 'f' ? -1 : -2;
      return face === 'f' ? 2 * k - 1 : 2 * k;
    }
    if (st.dbl) return face === 'f' ? 2 * k : 2 * k + 1;
    return face === 'f' ? k + 1 : BOARD_SLOT;
  };

  const face = (k: number, f: 'f' | 'b'): PageKey => {
    const id = pageForLeaf(k, f);
    if (id > host.pageCount) return BOARD_SLOT;
    return id;
  };

  const build = () => {
    st.cov = st.dbl && host.withCover;
    st.L = [];
    st.act.clear();
    st.n = st.dbl ? Math.floor(host.pageCount / 2) + 1 + (st.cov ? 1 : 0) : host.pageCount;
    for (let k = 0; k < st.n; k += 1) {
      const leaf: Leaf = {
        k,
        f: face(k, 'f'),
        b: face(k, 'b'),
        t: 0,
        v: 0,
        tg: 0,
        B: 24,
        w: 11,
        G: 0,
        gt: 0,
        drag: false,
        active: false,
      };
      st.L.push(leaf);
    }
    // Leaf rest index. The reader pairs pages as (anchor, anchor + 1) with an
    // odd anchor; a physical book pairs a leaf's verso with the next leaf's
    // recto, i.e. (anchor, anchor - 1). The two coincide only when the reader's
    // left page is the page before the right page — see the integration report,
    // "open question: spread parity". The engine keeps the physical mapping and
    // never re-numbers a page.
    const anchor = st.primary % 2 === 0 ? st.primary - 1 : st.primary;
    const rest = st.dbl
      ? clamp((anchor + 1) / 2 + (st.cov ? 0 : -1), st.cov ? 0 : 0, st.n - 1)
      : clamp(st.primary - 1, 0, host.pageCount - 1);
    st.fl = rest;
    st.L.forEach((l) => {
      l.t = l.tg = l.k < st.fl ? 1 : 0;
    });
    refresh();
  };

  const refresh = () => {
    const cOpen = st.cov && st.L[0] ? smooth(Math.min(1, st.L[0].t * 1.35)) : 1;
    // Themed drop shadow under the open book (donor `--gl`).
    if (typeof document !== 'undefined') {
      const el = st.host.hit;
      el.style.setProperty('--mushaf-fold-glow', `${st.cov ? 25 - 20 * cOpen : 5}%`);
    }
    st.primary = st.dbl ? Math.max(1, Math.min(host.pageCount, st.fl * 2)) : st.fl + 1;
    // The resting spread, in native page ids.
    const left = st.dbl ? st.L[Math.min(st.fl, st.L.length - 1)]?.b ?? 0 : st.L[st.fl]?.f ?? 1;
    const right = st.dbl ? st.L[Math.min(st.fl + 1, st.L.length - 1)]?.f ?? 0 : left;
    st.host.onSpread?.({
      left: left > 0 ? left : null,
      right: right > 0 ? right : null,
      coverOpen: cOpen,
    });
  };

  const desiredDensity = (r: HostRect) => {
    const cap = st.look === 'book' ? 12 : 4;
    const limits = st.gl.getParameter(st.gl.MAX_VIEWPORT_DIMS) as unknown as Int32Array;
    const maxBuffer = st.gl.getParameter(st.gl.MAX_RENDERBUFFER_SIZE) as number;
    const pad = Math.ceil(headroom + 12);
    const largestW = st.dbl ? 2 * st.pw + 2 * pad : st.pw + 2 * pad;
    const largestH = st.ph + 2 * pad;
    const frameW = Math.min(largestW, r.width + 2 * pad);
    const frameH = Math.min(largestH, r.height + 2 * pad);
    const budget = st.look === 'book' ? Math.sqrt((24 * 1024 * 1024) / (frameW * frameH)) : Infinity;
    return Math.max(
      0.5,
      Math.min(
        r.dpr,
        cap,
        budget,
        (maxBuffer - 4) / frameW,
        (maxBuffer - 4) / frameH,
        (limits[0] - 4) / largestW,
        (limits[1] - 4) / largestH,
      ),
    );
  };

  const layout = (next: HostRect) => {
    rect = next;
    if (st.act.size) {
      st.pendingLayout = true;
      return;
    }
    const wasSpread = st.dbl;
    st.dbl = host.mode === 'spread';
    st.look = st.dbl ? 'book' : 'paper';
    const R = NATIVE_RATIO;
    const aw = next.width;
    const ah = next.height;
    const pS = Math.min(aw, ah * R);
    const pD = Math.min(aw / 2, ah * R);
    st.pw = Math.max(120, st.dbl ? pD : pS);
    st.ph = st.pw / R;
    headroom = Math.ceil(st.ph * 0.08) + 3;
    st.dpr = desiredDensity(next);
    // Device-pixel grid: page box, book box and canvas are whole device pixels.
    const pwD = Math.floor(st.pw * st.dpr);
    const phD = Math.round(pwD / R);
    st.pw = pwD / st.dpr;
    st.ph = phD / st.dpr;
    st.sx = st.dbl ? 0 : st.pw / 2;
    if (wasSpread !== st.dbl || !st.L.length) build();
    else refresh();
    canvasBounds(false);
  };

  const canvasBounds = (expanded = false) => {
    const dpr = st.dpr;
    const padD = Math.ceil((headroom + (expanded ? 12 : 0)) * dpr);
    const bookWD = Math.round((st.dbl ? 2 : 1) * st.pw * dpr);
    const phDev = Math.round(st.ph * dpr);
    const fullW = bookWD + 2 * padD;
    const fullH = phDev + 2 * padD;
    st.CW = fullW / dpr;
    st.CH = fullH / dpr;
    st.viewportX = 0;
    st.viewportY = 0;
    st.viewportW = fullW;
    st.viewportH = fullH;
    opts.onLayout({
      cssWidth: fullW / dpr,
      cssHeight: fullH / dpr,
      deviceWidth: fullW,
      deviceHeight: fullH,
      left: -padD / dpr,
      top: -(padD / dpr),
      gridWidthDev: Math.round(rect.width * dpr),
      headroom,
    });
  };

  const bounds = (): [number, number] => (st.dbl ? [st.cov ? 0 : 1, st.n - 1] : [0, st.n - 1]);

  return { build, refresh, layout, canvasBounds, desiredDensity, bounds, pageForLeaf };
}
