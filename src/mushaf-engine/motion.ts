/**
 * Springs, turning, gesture capture and viewport lifecycle —
 * `donor/08-physics-input-reference.js` and `donor/09-viewport-lifecycle-reference.js`.
 *
 * Physics is verbatim: the critically-damped spring, the finger low-pass, the
 * velocity projection on release, the re-grab continuity and the cover close
 * sequence are unchanged.
 *
 * Integration-only changes (all named in the brief):
 *   • listeners are scoped to the reader host and removed on dispose;
 *   • pointer capture is taken only after a horizontal drag is recognised, so
 *     a tap and a word long-press keep reaching the native page;
 *   • editable/dialog targets are ignored, so keyboard and wheel never hijack
 *     an input;
 *   • no `document.body` writes; the host owns the box.
 */
import { clamp, type EngineState, type Leaf } from './state';
import { edgeX, solveT } from './geometry';
import type { BookApi } from './book';

export interface MotionDeps {
  st: EngineState;
  book: BookApi;
  draw: () => void;
  onSettle: () => void;
  canTurn: (dir: 1 | -1) => boolean;
  onFail: (reason: 'surface-error') => void;
}

export interface MotionApi {
  kick: () => void;
  turn: (dir: 1 | -1, speed?: number) => void;
  closeBook: () => void;
  isDragging: () => boolean;
  isSettled: () => boolean;
  dispose: () => void;
  /** True while the engine wants to own horizontal gestures. */
  accepts: (target: EventTarget | null) => boolean;
}

const IGNORE = 'input, textarea, select, button, a, [role="button"], [contenteditable="true"]';

export function createMotion({ st, book, draw, onSettle, canTurn }: MotionDeps): MotionApi {
  const hit = st.host.hit;
  const eventRoot = st.host.eventRoot ?? hit;
  let drag: null | {
    id: number;
    x: number;
    y: number;
    x0: number;
    e0: number;
    lf: Leaf | null;
    dead: boolean;
    hist: [number, number][];
  } = null;
  let run = false;
  let last = 0;
  let captured = false;

  const accepts = (target: EventTarget | null) => {
    const el = target as HTMLElement | null;
    if (!el || typeof el.closest !== 'function') return true;
    return !el.closest(IGNORE);
  };

  const kick = () => {
    if (!run) {
      run = true;
      last = performance.now();
      requestAnimationFrame(tick);
    }
  };

  const activate = (l: Leaf) => {
    l.active = true;
    st.act.add(l);
    book.canvasBounds(true);
    draw();
    kick();
  };

  const tick = (now: number) => {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    let settledAny = false;
    st.act.forEach((l) => {
      if (l.drag && l.raw !== undefined) l.tg += (l.raw - l.tg) * (1 - Math.exp(-dt * 45));
      const om = l.drag ? 34 : st.reduced ? 60 : l.w;
      const z = l.drag ? 0.95 : 0.92;
      const k = om * om;
      const c = 2 * z * om;
      const sub = Math.ceil(dt / 0.004);
      const h = dt / sub;
      for (let i = 0; i < sub; i += 1) {
        l.v += (-k * (l.t - l.tg) - c * l.v) * h;
        l.t += l.v * h;
      }
      l.t = clamp(l.t, 0, 1);
      l.pk = Math.max(l.pk || 0, Math.abs(l.v));
      l.B += ((st.reduced ? 0 : 24 + Math.min(30, Math.abs(l.v) * 16)) - l.B) * (1 - Math.exp(-dt * 9));
      l.G += ((st.reduced ? 0 : l.gt) - l.G) * (1 - Math.exp(-dt * 10));
      if (!l.drag && Math.abs(l.t - l.tg) < 0.0015 && Math.abs(l.v) < 0.03) {
        l.pk = 0;
        l.t = l.tg;
        l.v = 0;
        l.active = false;
        st.act.delete(l);
        const settled = l.tg;
        st.fl = settled ? l.k + 1 : l.k;
        settledAny = true;
      }
    });
    if (!st.act.size) {
      if (st.pendingLayout) {
        st.pendingLayout = false;
        run = false;
        book.layout({ width: st.W, height: st.H, dpr: st.dpr });
        if (settledAny) onSettle();
        return;
      }
      book.canvasBounds(false);
    }
    book.refresh();
    if (settledAny) onSettle();
    draw();
    if (st.act.size) requestAnimationFrame(tick);
    else run = false;
  };

  const turn = (dir: 1 | -1, speed = 9.5) => {
    if (st.act.size || !canTurn(dir)) return;
    const [lo, hi] = book.bounds();
    const k = dir > 0 ? (st.fl < hi ? st.fl : -1) : (st.fl > lo ? st.fl - 1 : -1);
    if (k < 0) return;
    const l = st.L[k];
    if (!l) return;
    l.drag = false;
    l.tg = dir > 0 ? 1 : 0;
    l.w = speed;
    l.gt = 0.6;
    activate(l);
    book.refresh();
  };

  const closeBook = () => {
    if (!st.cov || st.act.size) return;
    if (st.fl >= 2) {
      st.L.forEach((l) => {
        if (l.k >= 1) {
          l.t = l.tg = 0;
          l.v = 0;
        }
      });
      st.L[0].t = st.L[0].tg = 1;
      st.fl = 1;
      book.refresh();
    }
    window.setTimeout(() => turn(-1, 7.5), 90);
  };

  /* ---------- pointer ownership ---------- */
  const onDown = (e: PointerEvent) => {
    if (drag || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (!accepts(e.target)) return;
    const box = hit.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, e0: 0, lf: null, dead: false, hist: [] };
    captured = false;
  };

  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      end(e, true);
      return;
    }
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.lf) {
      if (Math.hypot(dx, dy) < 6) return;
      if (Math.abs(dx) < 0.6 * Math.abs(dy)) {
        if (Math.hypot(dx, dy) > 40) drag.dead = true;
        return;
      }
      const [lo, hi] = book.bounds();
      const dir = dx > 0 ? 1 : -1;
      if (!canTurn(dir)) {
        drag.dead = true;
        return;
      }
      const k = dir > 0 ? (st.fl < hi ? st.fl : -1) : (st.fl > lo ? st.fl - 1 : -1);
      if (k < 0) {
        drag.dead = true;
        return;
      }
      const l = st.L[k];
      if (!l) {
        drag.dead = true;
        return;
      }
      drag.lf = l;
      drag.x0 = e.clientX;
      drag.e0 = edgeX(st, l.t, l.B);
      l.raw = l.tg = l.t;
      l.drag = true;
      if (!captured) {
        try {
          hit.setPointerCapture(e.pointerId);
          captured = true;
        } catch {
          /* capture is an optimisation, not a requirement */
        }
      }
      activate(l);
    }
    const ddx = e.clientX - drag.x0;
    const l = drag.lf;
    const gain = st.dbl ? 2 / 1.7 : 2 / 0.8;
    l.raw = solveT(st, drag.e0 + gain * ddx, l.B);
    const box = hit.getBoundingClientRect();
    l.gt = clamp(((e.clientY - box.top) / st.ph) * 2 - 1);
    drag.hist.push([e.timeStamp, l.raw]);
    while (drag.hist.length > 2 && e.timeStamp - drag.hist[0][0] > 110) drag.hist.shift();
  };

  const end = (e: { pointerId?: number; timeStamp?: number }, cancel = false) => {
    if (!drag || (e.pointerId !== undefined && e.pointerId !== drag.id)) return;
    const g = drag;
    drag = null;
    if (captured) {
      try {
        hit.releasePointerCapture(g.id);
      } catch {
        /* already released */
      }
      captured = false;
    }
    if (g.dead || !g.lf) return;
    const l = g.lf;
    const h = g.hist;
    const f = h[0];
    const q = h[h.length - 1];
    const ts = e.timeStamp || performance.now();
    const vt = f && q && q[0] > f[0] && ts - q[0] < 90 && Math.abs(q[1] - f[1]) > 0
      ? clamp((q[1] - f[1]) / ((q[0] - f[0]) / 1000), -3, 3)
      : 0;
    const projected = (l.raw ?? l.t) + vt * 0.18;
    const dir = l.tg >= l.t ? 1 : -1;
    const to = cancel
      ? (l.k < st.fl ? 1 : 0)
      : dir > 0
        ? projected > 0.35 ? 1 : 0
        : projected < 0.65 ? 0 : 1;
    l.drag = false;
    l.tg = to;
    l.w = 11;
    kick();
  };

  const onUp = (e: PointerEvent) => {
    if (drag?.lf) {
      e.preventDefault();
      e.stopPropagation();
    }
    end(e);
  };
  const onCancel = (e: PointerEvent) => end(e, true);
  const onLost = (e: PointerEvent) => end(e, true);
  const onBlur = () => end({}, true);

  const onKeyDown = (e: KeyboardEvent) => {
    if (!accepts(e.target)) return;
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowLeft' || e.key === 'PageDown') {
      e.preventDefault();
      turn(1);
    } else if (e.key === 'ArrowRight' || e.key === 'PageUp') {
      e.preventDefault();
      turn(-1);
    }
  };

  let wheelAt = 0;
  const onWheel = (e: WheelEvent) => {
    if (!accepts(e.target)) return;
    const t = performance.now();
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 30 && t - wheelAt > 600) {
      wheelAt = t;
      turn(e.deltaX < 0 ? 1 : -1);
    }
  };

  eventRoot.addEventListener('pointerdown', onDown);
  eventRoot.addEventListener('pointermove', onMove);
  eventRoot.addEventListener('pointerup', onUp);
  eventRoot.addEventListener('pointercancel', onCancel);
  eventRoot.addEventListener('lostpointercapture', onLost);
  window.addEventListener('blur', onBlur);
  window.addEventListener('keydown', onKeyDown);
  eventRoot.addEventListener('wheel', onWheel, { passive: true });

  return {
    kick,
    turn,
    closeBook,
    isDragging: () => Boolean(drag?.lf),
    isSettled: () => st.act.size === 0,
    accepts,
    dispose: () => {
      eventRoot.removeEventListener('pointerdown', onDown);
      eventRoot.removeEventListener('pointermove', onMove);
      eventRoot.removeEventListener('pointerup', onUp);
      eventRoot.removeEventListener('pointercancel', onCancel);
      eventRoot.removeEventListener('lostpointercapture', onLost);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onKeyDown);
      eventRoot.removeEventListener('wheel', onWheel);
      drag = null;
    },
  };
}
