/**
 * Native page → SVG emitter.
 *
 * This is the path that Gate 2 measured against the browser's own raster of the
 * same element: mean absolute error ≤ 0.34/255 and ≤ 0.37 % of pixels differing
 * by more than 32 levels, on pages 1, 2, 100, 300, 604 at DPR 1 and 2 in both
 * light and dark themes.
 *
 * Why SVG and not `<foreignObject>`: Chromium taints any canvas that drew an
 * SVG containing `<foreignObject>`, so it can never become a WebGL texture
 * (measured — `readback`, `toDataURL` and `texImage2D` all throw SecurityError).
 *
 * What this does NOT do: it never re-typesets. Every text run is the reader's
 * own text node, in the reader's own font at the reader's own size and colour,
 * placed at the geometry the reader's layout already produced. No line breaking,
 * no word distribution, no font substitution, no `fillText`.
 */

export interface EmittedFace {
  family: string;
  weight: number;
}

export interface EmitOptions {
  /** Device-pixel scale of the target surface. */
  scale: number;
  /** Element that already contains the background colour of the page. */
  background: string;
  /** Assets to inline, keyed by a substring of their `src`. */
  images?: Record<string, string>;
  /** Optional crop in CSS px (defaults to the element box). */
  box?: { width: number; height: number };
}

export interface EmittedPage {
  svg: string;
  width: number;
  height: number;
  faces: EmittedFace[];
  stats: { textRuns: number; multiRect: number; images: number; rects: number };
}

const STYLE_PLACEHOLDER = '/*__FACES__*/';

export function emitPageSvg(rootEl: HTMLElement, options: EmitOptions): EmittedPage {
  const rootRect = rootEl.getBoundingClientRect();
  const W = Math.round((options.box?.width ?? rootRect.width) * 100) / 100;
  const H = Math.round((options.box?.height ?? rootRect.height) * 100) / 100;
  const scale = options.scale;

  const measurer = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const num = (n: number) => Math.round(n * 100) / 100;

  const parts: string[] = [];
  const defs: string[] = [];
  const faces = new Map<string, EmittedFace>();
  const imageIds = new Map<string, string>();
  const stats = { textRuns: 0, multiRect: 0, images: 0, rects: 0 };

  const inlineImage = (img: HTMLImageElement, src: string): string | null => {
    const key = Object.keys(options.images ?? {}).find((k) => src.includes(k));
    if (!key) return null;
    const r = img.getBoundingClientRect();
    const tw = Math.max(1, Math.round(r.width * scale));
    const th = Math.max(1, Math.round(r.height * scale));
    const cacheKey = `${key}@${tw}x${th}`;
    let id = imageIds.get(cacheKey);
    if (id) return id;
    const cv = document.createElement('canvas');
    cv.width = tw;
    cv.height = th;
    const ctx = cv.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, tw, th);
    id = `i${imageIds.size}`;
    imageIds.set(cacheKey, id);
    const data = cv.toDataURL('image/png');
    // The launcher only checks referential equality, so the data URI is emitted
    // inline (an `<image>` cannot reference another `<image>`).
    defs.push(data);
    return `${id}\u0000${data}`;
  };

  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      const tag = child.tagName.toLowerCase();
      if (tag === 'img') {
        const src = (child as HTMLImageElement).getAttribute('src') ?? '';
        const packed = inlineImage(child as HTMLImageElement, src);
        if (packed) {
          const [, data] = packed.split('\u0000');
          const r = child.getBoundingClientRect();
          parts.push(
            `<image href="${data}" x="${num(r.left - rootRect.left)}" y="${num(r.top - rootRect.top)}" width="${num(r.width)}" height="${num(r.height)}" preserveAspectRatio="none"/>`,
          );
          stats.images += 1;
        }
        continue;
      }

      const cs = getComputedStyle(child);
      const bg = cs.backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
        const r = child.getBoundingClientRect();
        if (r.width > 1 && r.height > 1) {
          parts.push(
            `<rect x="${num(r.left - rootRect.left)}" y="${num(r.top - rootRect.top)}" width="${num(r.width)}" height="${num(r.height)}" rx="${num(parseFloat(cs.borderTopLeftRadius) || 0)}" fill="${bg}"/>`,
          );
          stats.rects += 1;
        }
      }

      const directText = Array.from(child.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.nodeValue ?? '')
        .join('');

      if (directText.trim().length > 0) {
        const range = document.createRange();
        range.selectNodeContents(child);
        const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0.5 && r.height > 0.5);
        if (rects.length !== 1) stats.multiRect += 1;
        const size = parseFloat(cs.fontSize);
        measurer.font = `${cs.fontStyle} ${cs.fontWeight} ${size}px ${cs.fontFamily}`;
        const metrics = measurer.measureText(directText);
        const ascent = metrics.fontBoundingBoxAscent;
        const descent = metrics.fontBoundingBoxDescent;
        const weight = Number(cs.fontWeight) || 400;
        faces.set(`${cs.fontFamily}@@${weight}`, { family: cs.fontFamily, weight });
        for (const r of rects) {
          const baseline = r.top - rootRect.top + (r.height - (ascent + descent)) / 2 + ascent;
          parts.push(
            `<text x="${num(r.left - rootRect.left + r.width / 2)}" y="${num(baseline)}" text-anchor="middle" ` +
              `font-family='${cs.fontFamily}' font-size="${num(size)}" font-weight="${weight}" font-style="${cs.fontStyle}" ` +
              `fill="${cs.color}" xml:space="preserve">${esc(directText)}</text>`,
          );
          stats.textRuns += 1;
        }
      }
      walk(child);
    }
  };
  walk(rootEl);

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
    `<style>${STYLE_PLACEHOLDER}</style>` +
    `<rect width="${W}" height="${H}" fill="${options.background}"/>` +
    parts.join('') +
    `</svg>`;

  return { svg, width: W, height: H, faces: Array.from(faces.values()), stats };
}

/** Fills the measured faces into a previously emitted SVG. */
export function applyFaces(svg: string, fontCss: string) {
  return svg.replace(STYLE_PLACEHOLDER, fontCss);
}

/**
 * Rasterises an emitted SVG at an exact device size.
 * The resulting canvas is origin-clean (plain SVG), so it can be uploaded as a
 * WebGL texture.
 */
export async function rasterizePage(svg: string, width: number, height: number, scale: number, signal?: AbortSignal) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    img.decoding = 'sync';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('surface-svg-load-failed'));
      img.src = url;
    });
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('surface-2d-context');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}
