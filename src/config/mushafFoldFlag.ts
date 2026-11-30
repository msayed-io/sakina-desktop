/**
 * Feature flag for the transplanted fold engine.
 *
 * Default: OFF. The engine is only ever mounted when this returns true, and it
 * is read once at mount so flipping it back can never leave a half-drawn book.
 * Nothing else in the reader imports the engine, the surface provider or the
 * cover painter unless the flag is on (they are dynamically imported).
 */
export const MUSHAF_FOLD_FLAG_KEY = 'sakina_mushaf_fold_engine';

export function isMushafFoldEnabled(): boolean {
  try {
    return localStorage.getItem(MUSHAF_FOLD_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

export function setMushafFoldEnabled(enabled: boolean): void {
  try {
    if (enabled) localStorage.setItem(MUSHAF_FOLD_FLAG_KEY, '1');
    else localStorage.removeItem(MUSHAF_FOLD_FLAG_KEY);
  } catch {
    /* storage is optional; the flag simply stays off */
  }
}
