/**
 * Scene transforms, board edges and the draw loop — `donor/06-renderer.js`,
 * verbatim. `scene`, `xform`, `put`, `solid`, `pt`, `boardEdges`, `singleGeom`,
 * `visibleLeaves` and `draw` keep the donor's maths and draw order.
 *
 * Integration-only changes:
 *   • the debug global `window.__singleTurn` is not transplanted;
 *   • textures come from the adapter's cache instead of `paint()` directly;
 *   • `theme().board` is the app's own cover token.
 */
import { NC, clamp, smooth, type EngineState, type Leaf } from './state';
import { geom } from './geometry';
import { shadow as buildShadow } from './geometry';
import type { Pipeline } from './pipeline';
import type { TextureCache } from './textures';

const SQ = 0.021; // squares 3 mm
const TBD = 0.014; // board 2 mm
const TBLK = 0.14; // block ≈2 cm — as ratios of a 14 cm page
const TH0 = (14 * Math.PI) / 180;
const PH0 = (8 * Math.PI) / 180;

export interface Renderer {
  draw: () => void;
  layout: (opts: { dpr: number; W: number; H: number; canvasCssWidth: number; canvasCssHeight: number; viewport: { x: number; y: number; w: number; h: number } }) => void;
  readonly SQ: number;
  readonly TBD: number;
}

export function createRenderer(st: EngineState, pipe: Pipeline, textures: TextureCache): Renderer {
  const { gl, uniforms: u } = pipe;
  const zo = (l: Leaf) => (l.t < 0.5 ? st.n - l.k : l.k + 1);

  const scene = () => {
    const S = st.S;
    S.on = false;
    if (!(st.cov && st.dbl && st.L[0])) return;
    const a = 1 - smooth(Math.min(1, st.L[0].t * 1.35));
    if (a <= 0) return;
    const Wc = st.pw * (1 + SQ);
    S.on = true;
    S.c = Math.cos(TH0 * a);
    S.s = Math.sin(TH0 * a);
    S.cp = Math.cos(PH0 * a);
    S.sp = Math.sin(PH0 * a);
    S.px = -Wc / 2;
    S.pz = (-st.pw * TBLK) / 2;
    S.ox = (Wc / 2) * a;
  };

  const xform = (buf: Float32Array, count: number) => {
    const S = st.S;
    for (let i = 0; i < count; i += 1) {
      const o = i * 8;
      const x = buf[o] - S.px;
      const y = buf[o + 1];
      const z = buf[o + 2] - S.pz;
      const nx = buf[o + 5];
      const ny = buf[o + 6];
      const nz = buf[o + 7];
      let x1 = x * S.c + z * S.s;
      const z1 = -x * S.s + z * S.c;
      buf[o] = x1 + S.px + S.ox;
      buf[o + 1] = y * S.cp - z1 * S.sp;
      buf[o + 2] = y * S.sp + z1 * S.cp + S.pz;
      const nx1 = nx * S.c + nz * S.s;
      const nz1 = -nx * S.s + nz * S.c;
      buf[o + 5] = nx1;
      buf[o + 6] = ny * S.cp - nz1 * S.sp;
      buf[o + 7] = ny * S.sp + nz1 * S.cp;
    }
  };

  /** Board-edge strip buffer, separate from the leaf mesh. */
  const sb = new Float32Array(1024 * 8);
  const put = (o: number, x: number, y: number, z: number, uu: number, vv: number, nx: number, ny: number, nz: number) => {
    sb[o] = x; sb[o + 1] = y; sb[o + 2] = z; sb[o + 3] = uu; sb[o + 4] = vv;
    sb[o + 5] = nx; sb[o + 6] = ny; sb[o + 7] = nz;
  };

  const solid = (c: number, r: number, g: number, b: number, m: number) => {
    gl.uniform4f(u.uSolid, r, g, b, m);
    if (st.S.on) xform(sb, c);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, sb.subarray(0, c * 8));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, c);
    gl.uniform4f(u.uSolid, 0, 0, 0, 0);
  };

  /** Barycentric interpolation on the actual triangle-strip cell. */
  const pt = (s: number, v: number) => {
    const vb = st.vb;
    const f = Math.min(NC - 1e-6, Math.max(0, s * NC));
    const i = f | 0;
    const a = f - i;
    const o = i * 16;
    const out = new Array<number>(8);
    for (let k = 0; k < 8; k += 1) {
      out[k] = a + v <= 1
        ? vb[o + k] * (1 - a - v) + vb[o + 8 + k] * v + vb[o + 16 + k] * a
        : vb[o + 8 + k] * (1 - a) + vb[o + 16 + k] * (1 - v) + vb[o + 24 + k] * (a + v - 1);
    }
    return out;
  };

  const nz = (v: number[]) => {
    const k = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / k, v[1] / k, v[2] / k];
  };

  /** Face mask and board thickness share the same superellipse and hinge taper. */
  const boardEdges = (Wl: number, Hl: number, rc: number, edgeScale = 1, power = 4) => {
    const tb = st.pw * TBD * edgeScale;
    const r = rc;
    const rh = rc * edgeScale;
    const P: number[][] = [];
    const arc = (X: number, Y: number, R: number, a0: number) => {
      const xy = (a: number) => {
        const c = Math.cos(a);
        const s = Math.sin(a);
        return [X + R * Math.sign(c) * Math.abs(c) ** (2 / power), Y + R * Math.sign(s) * Math.abs(s) ** (2 / power)];
      };
      let angles = Array.from({ length: 49 }, (_, i) => a0 + (Math.PI * 0.5 * i) / 48);
      const A = xy(a0);
      const B = xy(a0 + Math.PI / 2);
      for (let i = 1; i < NC; i += 1) {
        const x = (i * Wl) / NC;
        if (x <= Math.min(A[0], B[0]) || x >= Math.max(A[0], B[0])) continue;
        let lo = a0;
        let hi = a0 + Math.PI / 2;
        for (let n = 0; n < 38; n += 1) {
          const m = (lo + hi) / 2;
          if ((xy(m)[0] < x) === (A[0] < B[0])) lo = m;
          else hi = m;
        }
        angles.push((lo + hi) / 2);
      }
      angles.sort((a, b) => a - b);
      const extra: number[] = [];
      for (let j = 0; j < angles.length - 1; j += 1) {
        let lo = angles[j];
        let hi = angles[j + 1];
        const mid = xy((lo + hi) / 2);
        const column = Math.min(NC - 1, Math.max(0, Math.floor((mid[0] / Wl) * NC)));
        const F = (a: number) => {
          const p = xy(a);
          return (p[0] / Wl) * NC + (p[1] / Hl) - column - 1;
        };
        const a = F(lo);
        const b = F(hi);
        if (a * b >= 0) continue;
        for (let n = 0; n < 38; n += 1) {
          const m = (lo + hi) / 2;
          if (F(lo) * F(m) <= 0) hi = m;
          else lo = m;
        }
        extra.push((lo + hi) / 2);
      }
      angles = angles.concat(extra).sort((a, b) => a - b);
      let last = a0;
      angles.forEach((a) => {
        if (a <= a0 + 1e-9 || a - last < 1e-9) return;
        last = a;
        const [x, y] = xy(a);
        const uu = R ? (x - X) / R : 0;
        const vv = R ? (y - Y) / R : 0;
        const N = nz([
          Math.sign(uu) * Math.abs(uu) ** (power - 1),
          Math.sign(vv) * Math.abs(vv) ** (power - 1),
          0,
        ]);
        P.push([x, y, N[0], N[1]]);
      });
    };

    P.push([rh, 0, 0, -1]);
    for (let i = 1; i < NC; i += 1) {
      const x = (Wl * i) / NC;
      if (x > rh && x < Wl - r) P.push([x, 0, 0, -1]);
    }
    P.push([Wl - r, 0, 0, -1]);
    arc(Wl - r, r, r, -Math.PI / 2);
    P.push([Wl, Hl - r, 1, 0]);
    arc(Wl - r, Hl - r, r, 0);
    for (let i = NC - 1; i > 0; i -= 1) {
      const x = (Wl * i) / NC;
      if (x > rh && x < Wl - r) P.push([x, Hl, 0, 1]);
    }
    P.push([rh, Hl, 0, 1]);
    arc(rh, Hl - rh, rh, Math.PI / 2);
    P.push([0, rh, -1, 0]);
    arc(rh, rh, rh, Math.PI);

    let c = 0;
    P.forEach(([uu, y, a, b]) => {
      const s = uu / Wl;
      const v = y / Hl;
      const q = pt(s, v);
      const A = pt(Math.min(1, s + 0.001), v);
      const B = pt(Math.max(0, s - 0.001), v);
      const C = pt(s, 1);
      const D = pt(s, 0);
      const T = nz([A[0] - B[0], A[1] - B[1], A[2] - B[2]]);
      const Y = nz([C[0] - D[0], C[1] - D[1], C[2] - D[2]]);
      const d = nz([T[0] * a + Y[0] * b, T[1] * a + Y[1] * b, T[2] * a + Y[2] * b]);
      put(c * 8, q[0], q[1], q[2], s, 0, d[0], d[1], d[2]);
      c += 1;
      put(c * 8, q[0] - q[5] * tb, q[1] - q[6] * tb, q[2] - q[7] * tb, s, 1, d[0], d[1], d[2]);
      c += 1;
    });
    const board = st.host.theme().board;
    solid(c, board[0] / 255, board[1] / 255, board[2] / 255, 2);
  };

  /** A single reading slot has no opposing page: end edge-on to the camera. */
  const singleGeom = (progress: number, B: number, G: number) => {
    const edgeOn = Math.atan2(st.pw * 8, st.pw / 2) / Math.PI;
    const ease = Math.sin(Math.PI * progress);
    geom(st, progress * edgeOn, B * ease, G * ease);
  };

  /** Only the frontmost resting face on either side is visible. */
  const visibleLeaves = () => {
    const candidates = st.L.filter((l) => l.k >= st.fl - 3 && l.k <= st.fl + 2 && (st.dbl || l.t < 0.999));
    const left = candidates.filter((l) => !l.active && l.t < 0.001).sort((a, b) => a.k - b.k)[0];
    const right = candidates.filter((l) => !l.active && l.t > 0.999).sort((a, b) => b.k - a.k)[0];
    return candidates
      .filter((l) => l.active || l === left || l === right || (l.t >= 0.001 && l.t <= 0.999))
      .sort((a, b) => (Number(a.active) - Number(b.active)) || (zo(a) - zo(b)));
  };

  const draw = () => {
    gl.viewport(st.viewportX, st.viewportY, st.viewportW, st.viewportH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(u.uC, st.CW, st.CH);
    gl.uniform1f(u.uD, st.pw * 8);
    gl.uniform1f(u.uPixelSize, 1 / st.dpr);
    gl.uniform1f(u.uLk, st.look === 'book' ? 0 : st.look === 'paper' ? 1 : 2);
    gl.uniform2f(u.uPageSize, st.pw, st.ph);
    gl.uniform4f(u.uSolid, 0, 0, 0, 0);
    gl.uniform1f(u.uRad, 0);
    gl.uniform1f(u.uCornerPower, 2);
    gl.uniform1f(u.uHingeRound, 0);
    gl.uniform1f(u.uSkinOffset, 0);
    scene();

    if (st.act.size && st.dbl) gl.uniform2fv(u.uHx, buildShadow(st, pipe.shadow));

    const moving = !st.dbl ? [...st.act][0] : null;
    if (moving) {
      // SINGLE-PAGE INVARIANT: the CURRENT page is always the moving face.
      const backward = moving.k < st.fl;
      const progress = backward ? 1 - moving.t : moving.t;
      const current = st.L[st.fl];
      const destination = backward ? moving : st.L[st.fl + 1];
      if (!current || !destination) return;
      gl.uniform1f(u.uOn, 0);
      gl.uniform1f(u.uMirror, 0);
      gl.frontFace(gl.CW);
      geom(st, 0, 0, 0);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, st.vb);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, textures.tex(destination.f));
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, textures.tex(0));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, (NC + 1) * 2);
      singleGeom(progress, moving.B, backward ? -moving.G : moving.G);
      if (backward) {
        for (let i = 0; i < st.vb.length; i += 8) {
          st.vb[i] = -st.vb[i];
          st.vb[i + 5] = -st.vb[i + 5];
        }
      }
      gl.uniform1f(u.uMirror, backward ? 1 : 0);
      gl.frontFace(backward ? gl.CCW : gl.CW);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, st.vb);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, textures.tex(current.f));
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, (NC + 1) * 2);
      gl.disable(gl.CULL_FACE);
      gl.frontFace(gl.CW);
      gl.uniform1f(u.uMirror, 0);
      return;
    }

    gl.uniform1f(u.uMirror, 0);
    visibleLeaves().forEach((l) => {
      const isC = st.cov && l.k === 0;
      const ce = isC ? smooth(clamp((l.t - 0.55) / 0.45, 0, 1)) : 1;
      const Wl = isC ? st.pw * (1 + SQ * (1 - ce)) : st.pw;
      const Hl = isC ? st.ph + 2 * SQ * st.pw * (1 - ce) : st.ph;
      const rp = Math.min(5.5, Wl * 0.012);
      const rc = isC ? Math.min(28, Wl * 0.065) * (1 - ce) + rp * ce : rp;
      const power = 2 + 2 * (1 - ce);
      gl.uniform2f(u.uPageSize, Wl, Hl);
      gl.uniform1f(u.uRad, isC ? rc : 0);
      gl.uniform1f(u.uCornerPower, isC ? power : 2);
      gl.uniform1f(u.uHingeRound, isC ? 1 - ce : 0);
      geom(st, l.t, l.B, l.G, Wl, Hl);
      if (isC && ce < 1) {
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        gl.depthMask(true);
        gl.clearDepth(1);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        boardEdges(Wl, Hl, rc, 1 - ce, power);
      }
      if (st.S.on) xform(st.vb, (NC + 1) * 2);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, st.vb);
      gl.uniform1f(u.uOn, st.act.size && !l.active ? 1 : 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, textures.tex(l.f));
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, textures.tex(l.b));
      if (isC && ce < 1) {
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.BACK);
        gl.uniform1f(u.uSkinOffset, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, (NC + 1) * 2);
        gl.cullFace(gl.FRONT);
        gl.uniform1f(u.uSkinOffset, st.pw * TBD * (1 - ce));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, (NC + 1) * 2);
        gl.uniform1f(u.uSkinOffset, 0);
        gl.disable(gl.CULL_FACE);
        gl.disable(gl.DEPTH_TEST);
      } else {
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, (NC + 1) * 2);
      }
    });
  };

  const layout: Renderer['layout'] = (opts) => {
    st.dpr = opts.dpr;
    st.W = opts.W;
    st.H = opts.H;
    st.CW = opts.canvasCssWidth;
    st.CH = opts.canvasCssHeight;
    st.viewportX = opts.viewport.x;
    st.viewportY = opts.viewport.y;
    st.viewportW = opts.viewport.w;
    st.viewportH = opts.viewport.h;
  };

  return { draw, layout, SQ, TBD };
}
