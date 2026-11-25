const STORAGE_KEY_PREFIX = "sakeenah-auth";
function getWebStorage(): Storage | null { return typeof window === "undefined" ? null : window.localStorage; }
function getKey(key: string): string { return `${STORAGE_KEY_PREFIX}:${key}`; }
export async function saveSession(session: string): Promise<void> { getWebStorage()?.setItem(getKey("session"), session); }
export async function getSession(): Promise<string | null> { return getWebStorage()?.getItem(getKey("session")) ?? null; }
export async function clearSession(): Promise<void> { getWebStorage()?.removeItem(getKey("session")); }
export const authStorage = {
  getItem: async (key: string) => key.endsWith("-auth-token") ? getSession() : getWebStorage()?.getItem(key) ?? null,
  setItem: async (key: string, value: string) => key.endsWith("-auth-token") ? saveSession(value) : getWebStorage()?.setItem(key, value),
  removeItem: async (key: string) => key.endsWith("-auth-token") ? clearSession() : getWebStorage()?.removeItem(key),
};
