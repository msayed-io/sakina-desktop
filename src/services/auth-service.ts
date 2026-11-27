import type { AuthChangeEvent, Session, User } from "@supabase/supabase-js";
import { invoke } from "@tauri-apps/api/core";
import { getSupabaseClient, isSupabaseConfigured } from "./supabase-client";

/** غلاف Tauri: سطح المكتب الحقيقي (وليس معاينة المتصفح). */
function isDesktopRuntime(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean((window as unknown as Record<string, unknown>)["__TAURI_INTERNALS__"]);
}

/**
 * عنوان العودة الأصلي المسجَّل في Supabase للتطبيق (نفس المستخدم في أندرويد).
 * على سطح المكتب لا يصح استخدام `<origin>/auth/callback` لأن أصل التطبيق هو
 * `http://tauri.localhost` ولا يخدم هذا المسار.
 */
export const NATIVE_AUTH_REDIRECT_URI = "com.sakeenah.app://auth/callback";


export type AuthUser = User;
export type AuthSession = Session;

function getWebRedirectUri(): string {
  if (typeof window === "undefined") return "/auth/callback";
  return `${window.location.origin}/auth/callback`;
}

export function getAuthRedirectUri(): string {
  return isDesktopRuntime() ? NATIVE_AUTH_REDIRECT_URI : getWebRedirectUri();
}

export function ensureAuthConfigured(): void {
  if (!isSupabaseConfigured()) {
    throw new Error("لم يتم إعداد Supabase بعد. راجع متغيرات البيئة المحلية.");
  }
}

export async function signInWithGoogle(): Promise<void> {
  ensureAuthConfigured();
  const supabase = getSupabaseClient();

  /* سطح المكتب (Tauri): لا نسمح للـWebView بالتنقّل إلى Google ثم الفشل في
     العودة. نأخذ رابط التفويض، ونلتقط رمز العودة داخل نافذة أصلية، ثم نستبدله
     بجلسة هنا (نفس PKCE verifier المخزَّن في هذه الواجهة). */
  if (isDesktopRuntime()) {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: NATIVE_AUTH_REDIRECT_URI,
        skipBrowserRedirect: true,
        queryParams: { access_type: "offline", prompt: "select_account" },
      },
    });
    if (error) throw error;
    if (!data.url) throw new Error("تعذر تهيئة رابط الدخول.");

    const callbackUrl = await invoke<string>("oauth_sign_in", {
      url: data.url,
      redirectUri: NATIVE_AUTH_REDIRECT_URI,
    });
    const code = new URL(callbackUrl).searchParams.get("code");
    if (!code) throw new Error("لم يصل رمز الدخول من Google.");
    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
    if (exchangeError) throw exchangeError;
    return;
  }

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: getAuthRedirectUri(),
      skipBrowserRedirect: false,
      queryParams: {
        access_type: "offline",
        prompt: "select_account",
      },
    },
  });

  if (error) throw error;
  // في المتصفح يتولّى Supabase إعادة التوجيه بنفسه (skipBrowserRedirect: false).
  void data;
}

export async function signInWithEmail(email: string, password: string): Promise<AuthSession> {
  ensureAuthConfigured();
  const { data, error } = await getSupabaseClient().auth.signInWithPassword({
    email: email.trim(),
    password,
  });

  if (error) throw error;
  if (!data.session) throw new Error("لم يتم إنشاء جلسة تسجيل الدخول.");
  return data.session;
}

export async function signUpWithEmail(email: string, password: string): Promise<AuthSession | null> {
  ensureAuthConfigured();
  const { data, error } = await getSupabaseClient().auth.signUp({
    email: email.trim(),
    password,
    options: {
      emailRedirectTo: getAuthRedirectUri(),
    },
  });

  if (error) throw error;
  return data.session;
}

export async function sendPasswordReset(email: string): Promise<void> {
  ensureAuthConfigured();
  const { error } = await getSupabaseClient().auth.resetPasswordForEmail(email.trim(), {
    redirectTo: getAuthRedirectUri(),
  });
  if (error) throw error;
}

/**
 * يحفظ الاسم الظاهر في ملف المستخدم الحقيقي (user_metadata).
 * الحساب يُخزّن الاسم داخل Supabase نفسه — لا جدول موازٍ ولا نسخة محلية،
 * وأي شاشة تقرأ user_metadata.full_name ترى التغيير فورًا.
 */
export async function updateDisplayName(name: string): Promise<AuthUser> {
  ensureAuthConfigured();
  const clean = name.trim();
  if (!clean) throw new Error("الاسم لا يمكن أن يكون فارغًا.");
  const { data, error } = await getSupabaseClient().auth.updateUser({
    data: { full_name: clean, name: clean },
  });
  if (error) throw error;
  if (!data.user) throw new Error("لم يتم تحديث الملف الشخصي.");
  return data.user;
}

export async function signOut(): Promise<void> {
  ensureAuthConfigured();
  const { error } = await getSupabaseClient().auth.signOut({ scope: "local" });
  if (error) throw error;
}

export async function getCurrentSession(): Promise<AuthSession | null> {
  if (!isSupabaseConfigured()) return null;
  const { data, error } = await getSupabaseClient().auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  if (!isSupabaseConfigured()) return null;
  const session = await getCurrentSession();
  return session?.user ?? null;
}

export function subscribeToAuthState(
  callback: (event: AuthChangeEvent, session: AuthSession | null) => void,
): () => void {
  if (!isSupabaseConfigured()) return () => undefined;
  const { data } = getSupabaseClient().auth.onAuthStateChange(callback);
  return () => data.subscription.unsubscribe();
}

export async function handleAuthCallback(url?: string): Promise<AuthSession | null> {
  if (!isSupabaseConfigured()) return null;
  const callbackUrl = url ?? (typeof window !== "undefined" ? window.location.href : "");
  if (!callbackUrl) return null;

  const parsed = new URL(callbackUrl);
  const code = parsed.searchParams.get("code");
  if (!code) return null;

  const { data, error } = await getSupabaseClient().auth.exchangeCodeForSession(code);
  if (error) throw error;

  if (typeof window !== "undefined") {
    window.history.replaceState({}, document.title, "/");
  }


  return data.session;
}

export function listenForNativeAuthCallback(_onSession: (session: AuthSession | null) => void, _onError?: (error: unknown) => void): () => void { return () => undefined; }

export function extractSharedConversationToken(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const match = parsed.pathname.match(/^\/shared\/chat\/([A-Za-z0-9_-]{32,96})\/?$/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

export function listenForNativeSharedConversationLink(_onToken: (token: string) => void): () => void { return () => undefined; }
