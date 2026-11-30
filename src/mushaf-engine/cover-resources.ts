/**
 * Cover stamp and cover resolution — `donor/02-cover-resources.js`, verbatim.
 *
 * The medallion is the approved artwork. Its exact bounds in the original
 * 1080×1080 PNG are used as a mask; the artwork is never re-drawn or re-designed.
 * Colours come from the app's own theme tokens instead of the donor's globals.
 */
import type { EngineState, PageKey } from './state';

/** Bounds of nontransparent artwork in the original 1080×1080 PNG. */
export const COVER_ART = { sx: 52, sy: 52, w: 978, h: 976 };

const SQ = 0.021;

export function makeCoverStamp(coverArt: HTMLImageElement, stamp: [number, number, number]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 978;
  c.height = 976;
  const q = c.getContext('2d') as CanvasRenderingContext2D;
  q.drawImage(coverArt, 52, 52, 978, 976, 0, 0, 978, 976);
  const im = q.getImageData(0, 0, 978, 976);
  const a = im.data;
  for (let i = 0; i < a.length; i += 4) {
    const r = a[i];
    const g = a[i + 1];
    const b = a[i + 2];
    const Y = (r + g + b) / 3;
    const ch = Math.max(r, g, b) - Math.min(r, g, b);
    const ink = Math.max((247 - Y) / 170, ch / 108);
    a[i] = stamp[0];
    a[i + 1] = stamp[1];
    a[i + 2] = stamp[2];
    a[i + 3] = Math.round(a[i + 3] * Math.max(0, Math.min(1, (ink - 0.06) / 0.76)));
  }
  q.putImageData(im, 0, 0);
  return c;
}

/**
 * Source resolution of a cover face.
 * 4096 px long edge at rest; the lining gets a small plain texture.
 */
export function coverPixels(st: EngineState, gl: WebGLRenderingContext | WebGL2RenderingContext, G2: boolean, no: PageKey): [number, number] {
  const w = st.pw * (1 + SQ);
  const h = st.ph + 2 * SQ * st.pw;
  const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  if (no === -2) {
    const k = Math.min(256 / w, max / Math.max(w, h));
    return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
  }
  const limit = Math.min(G2 ? 8192 : 4096, max);
  const density = Math.min(
    Math.max(4096 / h, st.dpr * 1.15),
    limit / Math.max(w, h),
    Math.sqrt((16 * 1024 * 1024) / (w * h)),
  );
  return [Math.max(1, Math.round(w * density)), Math.max(1, Math.round(h * density))];
}
