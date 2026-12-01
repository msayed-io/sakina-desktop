/**
 * Runtime switches for the reader's integrated physical Mushaf surface.
 * Both are enabled unless explicitly set to "0" so existing installs receive
 * the integrated experience; either can be disabled locally for rollback.
 */
export const MUSHAF_FOLD_FLAG_KEY = 'sakina_mushaf_fold_engine';
export const MUSHAF_COVER_FLAG_KEY = 'sakina_mushaf_cover';

function isEnabled(key: string): boolean {
  try {
    return localStorage.getItem(key) !== '0';
  } catch {
    return true;
  }
}

function setEnabled(key: string, enabled: boolean): void {
  try {
    localStorage.setItem(key, enabled ? '1' : '0');
  } catch {
    /* The in-memory default remains enabled if storage is unavailable. */
  }
}

export function isMushafFoldEnabled(): boolean {
  return isEnabled(MUSHAF_FOLD_FLAG_KEY);
}

export function setMushafFoldEnabled(enabled: boolean): void {
  setEnabled(MUSHAF_FOLD_FLAG_KEY, enabled);
}

export function isMushafCoverEnabled(): boolean {
  return isEnabled(MUSHAF_COVER_FLAG_KEY);
}

export function setMushafCoverEnabled(enabled: boolean): void {
  setEnabled(MUSHAF_COVER_FLAG_KEY, enabled);
}
