/**
 * Leaf geometry and contact shadow — `donor/05-geometry-shadow.js`, verbatim.
 * Curve, deformation, normals, the monotonic edge solver and the 1-D contact
 * shadow profile are unchanged; no equation was altered to ease integration.
 */
import { NC, PW, type EngineState } from './state';

const cx = new Float32Array(NC + 1);
const cz = new Float32Array(NC + 1);

/** Centre-line of a sheet bent by `B` degrees at turn progress `t`. */
export function curve(st: EngineState, t: number, B: number, Wl: number = st.pw) {
  const b = (B * Math.sin(Math.PI * t) * Math.PI) / 180;
  const ds = Wl / NC;
  let X = st.sx;
  let Z = 0;
  for (let i = 0; i <= NC; i += 1) {
    cx[i] = X;
    cz[i] = Z;
    const am = Math.PI * t + b * (((i + 0.5) / NC) ** PW - 0.5);
    X -= ds * Math.cos(am);
    Z += ds * Math.sin(am);
  }
}

/** Deformed mesh: two vertex rows with UV, normal and bend twist. */
export function geom(st: EngineState, t: number, B: number, G: number, Wl: number = st.pw, Hl: number = st.ph) {
  curve(st, t, B, Wl);
  const b = (B * Math.sin(Math.PI * t) * Math.PI) / 180;
  const tw = (G * 16 * Math.sin(Math.PI * t) * Math.PI) / 180;
  const hh = Hl / 2;
  const yp = G < 0 ? hh : -hh;
  let o = 0;
  const vb = st.vb;
  for (let i = 0; i <= NC; i += 1) {
    const s = i / NC;
    const al = Math.PI * t + b * (s ** PW - 0.5);
    const f = tw * s ** PW;
    const ca = Math.cos(al);
    const sa = Math.sin(al);
    const cp = Math.cos(f);
    const sp = Math.sin(f);
    for (let r = 0; r < 2; r += 1) {
      const e = (r ? hh : -hh) - yp;
      vb[o] = cx[i] - sa * sp * e;
      vb[o + 1] = yp + cp * e;
      vb[o + 2] = cz[i] - ca * sp * e;
      vb[o + 3] = s;
      vb[o + 4] = r;
      vb[o + 5] = cp * sa;
      vb[o + 6] = sp;
      vb[o + 7] = cp * ca;
      o += 8;
    }
  }
}

/** Horizontal displacement of the free edge at progress `t`. */
export function edgeX(st: EngineState, t: number, B: number) {
  curve(st, t, B);
  return cx[NC] - st.sx;
}

export interface ShadowTexture {
  hd: Uint8Array;
  texture: WebGLTexture;
  format: number;
}

/**
 * Contact shadow: a 1-D darkness profile over the floor x-axis, built from the
 * live centre-line of every moving leaf; max-combined, continuous in `t`.
 */
export function shadow(st: EngineState, s: ShadowTexture): [number, number] {
  const gl = st.gl;
  const HN = s.hd.length;
  const { hd } = s;
  hd.fill(0);
  const x0 = st.sx - st.pw * 1.3;
  const rg = st.pw * 2.6;
  const ds = st.pw / NC;
  const so = st.S.on ? st.S.ox : 0;
  st.act.forEach((l) => {
    curve(st, l.t, l.B);
    for (let i = 0; i <= NC; i += 1) {
      const cxs = cx[i] + so;
      const a = 0.15 * Math.exp(-cz[i] / (0.16 * st.pw));
      const w = ds * 0.9 + 0.22 * cz[i];
      const lo = Math.max(0, Math.floor(((cxs - 3 * w - x0) / rg) * HN));
      const hi = Math.min(HN - 1, Math.ceil(((cxs + 3 * w - x0) / rg) * HN));
      for (let j = lo; j <= hi; j += 1) {
        const u = (((j + 0.5) / HN) * rg + x0 - cxs) / w;
        const v = ((a * Math.exp(-u * u)) / 0.3) * 255;
        if (v > hd[j]) hd[j] = v;
      }
    }
  });
  gl.activeTexture(gl.TEXTURE2);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, HN, 1, s.format, gl.UNSIGNED_BYTE, hd);
  return [x0, rg];
}

/** Finger x → progress (monotonic). Unchanged bisection from the donor. */
export function solveT(st: EngineState, x: number, B: number) {
  let a = 0;
  let b = 1;
  for (let i = 0; i < 16; i += 1) {
    const m = (a + b) / 2;
    if (edgeX(st, m, B) < x) a = m;
    else b = m;
  }
  return (a + b) / 2;
}
