/**
 * Page texture cache — `donor/04-texture-cache.js`, verbatim upload path.
 *
 * WebGL1 POT resampling, mipmaps, anisotropy, eviction with `deleteTexture`
 * and the cover/lining special cases are unchanged. Two integration-only
 * additions, both required by the brief's lifecycle rules:
 *   • `paint()` is the adapter (native page surface), never a donor page;
 *   • the cache is bounded by BOTH entry count (donor 16) and a byte budget,
 *     so a 604-page mushaf cannot blow the GPU memory.
 */
import type { Pipeline } from './pipeline';
import type { EngineHost, PageKey } from './state';

const MAX_ENTRIES = 16;
const BYTE_BUDGET = 160 * 1024 * 1024;

export interface TextureCache {
  tex: (key: PageKey) => WebGLTexture;
  drop: () => void;
  invalidate: (keys?: PageKey[]) => void;
  stats: () => { entries: number; bytes: number };
}

export function createTextureCache(pipe: Pipeline, host: EngineHost): TextureCache {
  const { gl, G2, aniso } = pipe;
  const TX = new Map<PageKey, { texture: WebGLTexture; bytes: number }>();
  let bytes = 0;

  const dropKey = (key: PageKey) => {
    const entry = TX.get(key);
    if (!entry) return;
    gl.deleteTexture(entry.texture);
    bytes -= entry.bytes;
    TX.delete(key);
  };

  const evict = () => {
    while (TX.size > MAX_ENTRIES || bytes > BYTE_BUDGET) {
      const oldest = TX.keys().next();
      if (oldest.done) break;
      // Never evict a structural slot that is about to be drawn again.
      const key = oldest.value;
      if ((TX.size <= 1 && bytes <= BYTE_BUDGET) || key < 0) {
        const next = TX.keys();
        next.next();
        const second = next.next();
        if (second.done) break;
        dropKey(second.value);
        continue;
      }
      dropKey(key);
    }
  };

  const tex = (key: PageKey) => {
    const hit = TX.get(key);
    if (hit) return hit.texture;

    let cn = host.paint(key, 0, 0);
    if (!cn) {
      // At rest, a leaf's reverse face is not rasterized. Use the theme-matched
      // paper board only for that unprepared texture slot so WebGL can present
      // the real folded spread as soon as its visible page surfaces are ready.
      // Page-turn availability still checks real provider surfaces, and a
      // missing structural/cover surface remains a hard error.
      if (key <= 0) throw new Error('surface-not-ready');
      return tex(0);
    }

    if (!G2) {
      const cap = key < 0
        ? Math.min(4096, 2 ** Math.floor(Math.log2(gl.getParameter(gl.MAX_TEXTURE_SIZE))))
        : 2048;
      const POT = (v: number) => 1 << Math.ceil(Math.log2(v));
      const source = cn as HTMLCanvasElement;
      const w2 = Math.min(cap, POT(source.width));
      const h2 = Math.min(cap, POT(source.height));
      if (w2 !== source.width || h2 !== source.height) {
        const c2 = document.createElement('canvas');
        c2.width = w2;
        c2.height = h2;
        const q2 = c2.getContext('2d') as CanvasRenderingContext2D;
        if (key < 0) {
          q2.imageSmoothingEnabled = true;
          q2.imageSmoothingQuality = 'high';
        }
        q2.drawImage(source, 0, 0, w2, h2);
        cn = c2;
      }
    }

    const texture = gl.createTexture() as WebGLTexture;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cn as TexImageSource);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (aniso) {
      gl.texParameterf(
        gl.TEXTURE_2D,
        aniso.TEXTURE_MAX_ANISOTROPY_EXT,
        key < 0 ? Math.min(16, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 4,
      );
    }

    const src = cn as HTMLCanvasElement;
    const size = (src.width || 1) * (src.height || 1) * 4;
    // Drop the adapter's intermediate canvas once it is uploaded.
    if (key < 0) host.releaseSurface?.(key);

    TX.set(key, { texture, bytes: size });
    bytes += size;
    evict();
    return texture;
  };

  return {
    tex,
    drop: () => {
      TX.forEach((entry) => gl.deleteTexture(entry.texture));
      TX.clear();
      bytes = 0;
    },
    invalidate: (keys) => {
      if (!keys) {
        TX.forEach((entry) => gl.deleteTexture(entry.texture));
        TX.clear();
        bytes = 0;
        return;
      }
      keys.forEach(dropKey);
    },
    stats: () => ({ entries: TX.size, bytes }),
  };
}
