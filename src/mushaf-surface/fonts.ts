/**
 * Font resources for the page surface.
 *
 * The surface must carry the *same* faces the live page uses, as data URIs,
 * because an SVG loaded as an image may not fetch anything external.
 * Nothing here selects a font: the families come from the live page's own
 * computed styles, and the bytes come from the app's existing font pipeline
 * (`QcfFontStorage` for QCF pages, `/fonts/*` for identity faces).
 */
import { QcfFontStorage } from '@/services/QcfFontStorage';

const cache = new Map<string, Promise<string>>();

const STATIC_FACES: Record<string, { file: string; weight: number }[]> = {
  'Thmanyah Sans': [
    { file: '/fonts/thmanyahsans-Regular.woff2', weight: 400 },
    { file: '/fonts/thmanyahsans-Bold.woff2', weight: 700 },
  ],
  'Thmanyah Serif Display': [
    { file: '/fonts/thmanyahserifdisplay-Bold.woff2', weight: 700 },
    { file: '/fonts/thmanyahserifdisplay-Black.woff2', weight: 900 },
  ],
  'Thmanyah Serif Text': [
    { file: '/fonts/thmanyahseriftext-Regular.woff2', weight: 400 },
    { file: '/fonts/thmanyahseriftext-Medium.woff2', weight: 500 },
  ],
};

const toBase64 = async (url: string) => {
  const res = await fetch(url);
  const buf = await res.arrayBuffer();
  let binary = '';
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
};

/** Identity/brand face bytes, keyed by family + weight. */
export function staticFace(family: string, weight: number, baseUrl = ''): Promise<string> | null {
  const faces = STATIC_FACES[family];
  if (!faces) return null;
  const pick = faces.find((f) => f.weight === weight) ?? faces[0];
  const key = `static:${pick.file}`;
  if (!cache.has(key)) {
    cache.set(key, toBase64(`${baseUrl}${pick.file}`));
  }
  return cache.get(key) as Promise<string>;
}

/** QCF page-face bytes, from the app's own offline font store. */
export function qcfFace(pageNumber: number): Promise<string> {
  const key = `qcf:${pageNumber}`;
  if (!cache.has(key)) {
    cache.set(
      key,
      QcfFontStorage.readFontAsBlobUrl(pageNumber).then((blobUrl) => toBase64(blobUrl)),
    );
  }
  return cache.get(key) as Promise<string>;
}

export interface FaceRequest {
  family: string;
  weight: number;
}

/**
 * Builds the `@font-face` block for exactly the faces a page actually used.
 * The families are resolved by their real names, never by guessing.
 */
export async function buildFontCss(faces: FaceRequest[], baseUrl = ''): Promise<string> {
  const rules: string[] = [];
  const seen = new Set<string>();
  for (const face of faces) {
    const qcf = /QCF_P(\d{3})/.exec(face.family);
    if (qcf) {
      const family = `QCF_P${qcf[1]}`;
      if (seen.has(family)) continue;
      seen.add(family);
      try {
        const b64 = await qcfFace(Number(qcf[1]));
        rules.push(`@font-face{font-family:'${family}';src:url(data:font/woff2;base64,${b64}) format('woff2');font-weight:400;font-style:normal;font-display:block}`);
      } catch {
        // A missing page face is a surface error, never a silent fallback.
        throw new Error(`qcf-face-missing:${family}`);
      }
      continue;
    }
    for (const name of Object.keys(STATIC_FACES)) {
      if (!face.family.includes(name)) continue;
      const key = `${name}:${face.weight}`;
      if (seen.has(key)) continue;
      const pending = staticFace(name, face.weight, baseUrl);
      if (!pending) continue;
      seen.add(key);
      const b64 = await pending;
      const resolved = (STATIC_FACES[name].find((f) => f.weight === face.weight) ?? STATIC_FACES[name][0]).weight;
      rules.push(`@font-face{font-family:'${name}';src:url(data:font/woff2;base64,${b64}) format('woff2');font-weight:${resolved};font-style:normal;font-display:block}`);
    }
  }
  return rules.join('');
}

/** Drops cached bytes for a page after its font revision changes. */
export function forgetFace(family: string) {
  for (const key of [...cache.keys()]) {
    if (key.startsWith(`qcf:`) && family === 'qcf') cache.delete(key);
  }
}
