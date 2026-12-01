/**
 * Mushaf fold engine — transplanted from the donor V9 pack, verbatim maths.
 *
 * Provenance: `donor/00-state-reference.js`, `donor/05-geometry-shadow.js`,
 * `donor/06-renderer.js`, `donor/01-gpu-pipeline.js`, `donor/04-texture-cache.js`.
 * Every equation below is the donor's; only the *bindings* changed
 * (module scope instead of page globals, native page ids instead of donor
 * script pages, native page ratio instead of the donor's `.71`).
 *
 * Nothing here knows what a Qur'an page looks like. Pages arrive as surfaces
 * from `src/mushaf-surface` through `paint()`.
 */

/** Mesh columns along the page width (donor `NC`). */
export const NC = 48;
/** Mesh power curve (donor `PW`). */
export const PW = 1.6;

export type PageKey = number; // native page id 1..604, or structural slot -1/-2/0

export interface Leaf {
  k: number;
  f: PageKey;
  b: PageKey;
  t: number;
  v: number;
  tg: number;
  B: number;
  w: number;
  G: number;
  gt: number;
  drag: boolean;
  active: boolean;
  raw?: number;
  pk?: number;
}

export interface EngineMetrics {
  /** Native page width in layout units (17em of the reader's page box). */
  pw: number;
  /** Native page height in layout units (27.75em). */
  ph: number;
}

export interface EngineTheme {
  dark: boolean;
  /** Cover board tint (RGB 0..255), read from the app's own cover tokens. */
  board: [number, number, number];
  /** Stamped medallion tint. */
  stamp: [number, number, number];
  /** Lining colour for the inside board. */
  lining: string;
}

export interface EngineHost {
  canvas: HTMLCanvasElement;
  /** The element that owns pointer gestures (the caller's own hit plane). */
  hit: HTMLElement;
  /** Ancestor that receives events bubbling from the native reader page DOM. */
  eventRoot?: HTMLElement;
  /** Renders a page surface at a given sampling density; null = not ready. */
  paint: (key: PageKey, pixelWidth: number, pixelHeight: number) => CanvasImageSource | null;
  /** Sizes that the cover painter needs, in device pixels. */
  coverPixels: (key: PageKey) => [number, number];
  theme: () => EngineTheme;
  /** Called once a turn has physically completed and settled. */
  onCommit?: (pages: { f: PageKey; b: PageKey }) => void;
  /** Called when the engine cannot continue (context loss, missing surface). */
  onFail?: (reason: 'context-lost' | 'surface-error' | 'unsupported') => void;
  /** Reports the resting spread so the reader can commit its own navigation. */
  onSpread?: (info: { left: number | null; right: number | null; coverOpen: number }) => void;
  /** Adapter hook: drop any intermediate surface it kept for this key. */
  releaseSurface?: (key: PageKey) => void;
  reducedMotion?: boolean;
}

export const clamp = (v: number, a = -1, b = 1) => Math.max(a, Math.min(b, v));
export const toAr = (n: number | string) =>
  String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
export const smooth = (x: number) => x * x * (3 - 2 * x);

/** Shared mutable engine state (donor module-level globals, scoped). */
export interface EngineState {
  host: EngineHost;
  gl: WebGLRenderingContext | WebGL2RenderingContext;
  G2: boolean;
  NC: number;
  pw: number;
  ph: number;
  /** Left edge of the mesh in layout space; 0 for a spread, pw/2 for one page. */
  sx: number;
  vb: Float32Array;
  /** Scene tilt state (donor `S`). */
  S: { on: boolean; c: number; s: number; cp: number; sp: number; px: number; pz: number; ox: number };
  L: Leaf[];
  act: Set<Leaf>;
  /** Current leaf index at rest. */
  fl: number;
  n: number;
  dbl: boolean;
  cov: boolean;
  look: 'book' | 'paper' | 'flat';
  dpr: number;
  W: number;
  H: number;
  /** Canvas geometry in CSS pixels + device viewport for the shader. */
  CW: number;
  CH: number;
  viewportX: number;
  viewportY: number;
  viewportW: number;
  viewportH: number;
  reduced: boolean;
  running: boolean;
  last: number;
  pendingLayout: boolean;
  primary: number;
}

export function createState(host: EngineHost, gl: WebGLRenderingContext | WebGL2RenderingContext, G2: boolean, metrics: EngineMetrics): EngineState {
  return {
    host,
    gl,
    G2,
    NC,
    pw: metrics.pw,
    ph: metrics.ph,
    sx: 0,
    vb: new Float32Array((NC + 1) * 16),
    S: { on: false, c: 1, s: 0, cp: 1, sp: 0, px: 0, pz: 0, ox: 0 },
    L: [],
    act: new Set<Leaf>(),
    fl: 0,
    n: 0,
    dbl: false,
    cov: false,
    look: 'book',
    dpr: 1,
    W: 0,
    H: 0,
    CW: 0,
    CH: 0,
    viewportX: 0,
    viewportY: 0,
    viewportW: 1,
    viewportH: 1,
    reduced: Boolean(host.reducedMotion),
    running: false,
    last: 0,
    pendingLayout: false,
    primary: 0,
  };
}
