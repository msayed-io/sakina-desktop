import type { AuthChangeEvent, Session, SupabaseClient, User } from "@supabase/supabase-js";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getSupabaseClient, isSupabaseConfigured } from "./supabase-client";
import { clearSession } from "./storage-service";

/** غلاف Tauri: سطح المكتب الحقيقي (وليس معاينة المتصفح). */
function isDesktopRuntime(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean((window as unknown as Record<string, unknown>)["__TAURI_INTERNALS__"]);
}

/** عنوان العودة الأصلي للمخطط الخاص، ويظل مستخدمًا للبريد والروابط غير OAuth. */
export const NATIVE_AUTH_REDIRECT_URI = "com.sakeenah.app://auth/callback";
/**
 * صفحة handoff عامة واحدة فقط لـ Google OAuth على Windows.
 * يمررها Workflow البناء من متغير Vercel الخاص بـDesktop بعد معرفة النطاق.
 * الرجوع إلى المخطط الخاص يحافظ على تسجيل الدخول إذا لم يُضبط المتغير بعد.
 */
export const DESKTOP_OAUTH_REDIRECT_URI =
  import.meta.env.VITE_DESKTOP_OAUTH_REDIRECT_URI?.trim() || NATIVE_AUTH_REDIRECT_URI;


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

/* ── الدخول عبر متصفح النظام (سطح المكتب) ───────────────────────────────
   WebView داخل التطبيق لا يملك كوكيز المستخدم، وجوجل ترفض المتصفحات المضمّنة.
   لذلك: نفتح رابط التفويض في Chrome/Edge، ويعود التطبيق عبر المخطّط
   com.sakeenah.app://auth/callback بعد صفحة handoff العامة؛ الصفحة تفتح المخطط
   الخاص داخل التطبيق وتبقى كتأكيد للمستخدم في تبويبة المتصفح. */

const OAUTH_EVENT = "sakina://oauth-callback";
const OAUTH_WAIT_MS = 300_000;
/** لا نقبل رابط عودة أقدم من هذا (يمنع استهلاك رمز قديم من محاولة سابقة). */
const PENDING_MAX_AGE_MS = 120_000;
/** مهلة إضافية قبل أن نستشير الرابط المعلّق بعد بدء الاستماع. */
const PENDING_GRACE_MS = 4_000;

/** سجل تشخيص حقيقي على القرص (ملف auth.log في مجلد بيانات التطبيق). */
function authLog(message: string): void {
  if (!isDesktopRuntime()) return;
  void invoke("auth_log", { message }).catch(() => undefined);
}

function describeAuthError(error: unknown): string {
  if (!error || typeof error !== "object") return String(error ?? "خطأ غير معروف");
  const e = error as { name?: string; message?: string; status?: number; code?: string };
  const parts = [e.name, e.message, e.status ? `status=${e.status}` : "", e.code ? `code=${e.code}` : ""];
  return parts.filter(Boolean).join(" | ") || "خطأ غير معروف";
}

/* ── مفتاح PKCE: نلتقطه بعد توليد رابط التفويض ونعيده إن اختفى ─────────────
   supabase-js يخزّنه تحت `<storageKey>-flow-<id>-code-verifier` ونسخة قديمة
   تحت `<storageKey>-code-verifier`. التقاطه في الذاكرة يجعل الاستبدال لا يعتمد
   على بقاء التخزين سليمًا بين فتح المتصفح والعودة منه. */
type VerifierSnapshot = { key: string; value: string };

function snapshotPkceVerifier(flowId: string | null): VerifierSnapshot | null {
  try {
    const storage = window.localStorage;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && key.endsWith("-code-verifier")) keys.push(key);
    }
    if (!keys.length) return null;
    const slot = flowId ? keys.find((key) => key.endsWith(`-flow-${flowId}-code-verifier`)) : undefined;
    const legacy = keys.find((key) => key.endsWith("-auth-token-code-verifier"));
    const key = slot ?? legacy ?? keys[0];
    const value = storage.getItem(key);
    return value ? { key, value } : null;
  } catch {
    return null;
  }
}

function restorePkceVerifier(snapshot: VerifierSnapshot | null): void {
  if (!snapshot) return;
  try {
    const storage = window.localStorage;
    if (storage.getItem(snapshot.key) === null) {
      storage.setItem(snapshot.key, snapshot.value);
      authLog("pkce: restored verifier");
    }
  } catch {
    /* التخزين غير متاح — سيظهر الخطأ الحقيقي من الاستبدال */
  }
}

async function waitForNativeCallback(): Promise<string> {
  /* قناتان متوازيتان لنفس الحدث:
     (١) حدث Tauri لحظي، (٢) استقصاء الرابط المعلّق من الطبقة الأصلية كل ١.٥ ثانية.
     الاعتماد على الأحداث وحدها يجعل أي خلل في قناة الأحداث فشلًا صامتًا كاملًا،
     والاستقصاء يضمن الوصول ما دام الرابط وصل إلى التطبيق فعلًا. */
  return await new Promise<string>((resolve, reject) => {
    let dispose: (() => void) | undefined;
    let settled = false;
    let poll = 0;
    let startedAt = 0;
    const stopPolling = () => {
      if (poll) window.clearInterval(poll);
      poll = 0;
    };
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      stopPolling();
      dispose?.();
      fn();
    };

    const timer = window.setTimeout(() => {
      void invoke<{ protocolRegistered?: boolean }>("auth_diagnostics")
        .then((state) => state?.protocolRegistered)
        .catch(() => undefined)
        .then((registered) => {
          authLog(`timeout after ${Math.round((Date.now() - startedAt) / 1000)}s: protocolRegistered=${String(registered)}`);
          finish(() =>
            reject(
              new Error(
                registered === false
                  ? "لم يصل التطبيق أي إشارة عودة من المتصفح، ومخطّط com.sakeenah.app غير مسجَّل في ويندوز. أعد تشغيل التطبيق ثم حاول."
                  : "لم يصل التطبيق أي إشارة عودة من المتصفح. تأكد من إتمام تسجيل الدخول في المتصفح ثم حاول مرة أخرى.",
              ),
            ),
          );
        });
    }, OAUTH_WAIT_MS);

    void listen<string>(OAUTH_EVENT, (event) => {
      if (typeof event.payload === "string" && event.payload) {
        authLog("callback via event");
        finish(() => resolve(event.payload));
      }
    })
      .then((unlisten) => {
        dispose = unlisten;
      })
      .catch((err) => {
        // لا نُسقط المحاولة بسبب قناة الأحداث: الاستقصاء يكفي.
        authLog(`listen failed: ${describeAuthError(err)}`);
      });

    startedAt = Date.now();
    poll = window.setInterval(() => {
      if (settled) {
        stopPolling();
        return;
      }
      void invoke<string | null>("oauth_pending_url", { maxAgeMs: OAUTH_WAIT_MS })
        .then((pending) => {
          if (pending) {
            authLog("callback via polling");
            finish(() => resolve(pending));
          }
        })
        .catch(() => undefined);
    }, 1500);
  });
}

/** إكمال الجلسة من رابط العودة: رمز PKCE، أو رموز ضمن الـfragment. */
async function completeSessionFromCallback(
  supabase: SupabaseClient,
  callbackUrl: string,
  verifier: VerifierSnapshot | null,
  flowId: string | null,
): Promise<void> {
  const url = new URL(callbackUrl);
  const code = url.searchParams.get("code");

  if (code) {
    restorePkceVerifier(verifier);
    const attempt = async () =>
      await supabase.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
    let result = await attempt();
    const missingVerifier =
      result.error &&
      (/code verifier/i.test(result.error.message ?? "") ||
        result.error.name === "AuthPKCECodeVerifierMissingError");
    if (missingVerifier) {
      // محاولة ثانية بعد إعادة المفتاح من الذاكرة.
      restorePkceVerifier(verifier);
      result = await attempt();
    }
    if (result.error) {
      const described = describeAuthError(result.error);
      authLog(`exchange failed: ${described}`);
      throw new Error(`تعذر استبدال رمز الدخول بجلسة (${described}).`);
    }
    authLog("exchange ok");
    return;
  }

  const params = new URLSearchParams(url.hash.replace(/^#/, ""));
  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  if (accessToken && refreshToken) {
    const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    if (error) {
      authLog(`setSession failed: ${describeAuthError(error)}`);
      throw error;
    }
    authLog("setSession ok");
    return;
  }

  const authError = url.searchParams.get("error_description") ?? url.searchParams.get("error");
  const described = authError ? decodeURIComponent(authError) : "لا يوجد رمز ولا رموز في رابط العودة";
  authLog(`callback without code: ${described}`);
  throw new Error(`وصل رابط العودة بلا رمز دخول (${described}).`);
}

/**
 * إن كان التطبيق قد أُقلع من رابط العودة (المستخدم أكمل الدخول في المتصفح بينما
 * كان التطبيق مغلقًا) نكمل الجلسة فور الجاهزية بدل تعليقها.
 */
export async function resumePendingOAuth(): Promise<boolean> {
  if (!isDesktopRuntime() || !isSupabaseConfigured()) return false;
  const pending = await invoke<string | null>("oauth_pending_url", { maxAgeMs: PENDING_MAX_AGE_MS }).catch(
    () => null,
  );
  if (!pending) return false;
  authLog("boot: completing pending callback");
  await completeSessionFromCallback(getSupabaseClient(), pending, null, null);
  return true;
}

export async function signInWithGoogle(): Promise<void> {
  ensureAuthConfigured();
  const supabase = getSupabaseClient();

  if (isDesktopRuntime()) {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: DESKTOP_OAUTH_REDIRECT_URI,
        skipBrowserRedirect: true,
        queryParams: { access_type: "offline", prompt: "select_account" },
      },
    });
    if (error) throw error;
    if (!data.url) throw new Error("تعذر تهيئة رابط الدخول.");

    const flowId = (data as { flowId?: string | null }).flowId ?? null;
    const verifier = snapshotPkceVerifier(flowId);
    authLog(`oauth start: flowId=${flowId ?? "none"} verifier=${verifier ? "captured" : "MISSING"}`);

    // نبدأ الاستماع قبل فتح المتصفح حتى لا يضيع رابط سريع.
    const waiting = waitForNativeCallback();
    await invoke("open_external_url", { url: data.url });
    authLog("browser opened");

    const callbackUrl = await waiting;
    authLog(`callback received: ${callbackUrl.replace(/([?&#](?:code|access_token)=)[^&]+/g, "$1***")}`);
    await completeSessionFromCallback(supabase, callbackUrl, verifier, flowId);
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

/* ── الخروج ─────────────────────────────────────────────────────────────
   السبب الجذري (قياس من auth-js): `_signOut` يستدعي admin.signOut (طلب شبكة
   إلى /logout) وهو ماسك قفل `navigator.locks` **قبل** أن يمسح الجلسة محليًا.
   فإذا تأخّرت الشبكة أو كان القفل مشغولًا، لا يتغيّر شيء على الشاشة — وهو
   بالضبط ما يظهر كـ«زر الخروج لا يعمل بسرعة ولا بدقة».
   العلاج: محاولة الإبطال على الخادم لا تحجب المحو المحلي. إن لم تُحسم خلال
   700ms نمسح الجلسة من الذاكرة والتخزين فورًا (نفس نتيجة signOut المحلي)،
   ويُترك الإبطال البعيد يكمل في الخلفية. */
const SIGN_OUT_LOCAL_BUDGET_MS = 700;

export async function signOut(): Promise<void> {
  ensureAuthConfigured();
  const client = getSupabaseClient();
  const remote = client.auth.signOut({ scope: "local" });
  const settled = await Promise.race([
    remote.then(() => true, () => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), SIGN_OUT_LOCAL_BUDGET_MS)),
  ]);
  if (settled) return;

  const auth = client.auth as unknown as { _removeSession?: () => Promise<void> };
  try {
    await auth._removeSession?.();
  } finally {
    await clearSession();
  }
  void remote.catch(() => undefined);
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
