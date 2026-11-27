//! مصادقة سطح المكتب — نافذة OAuth داخلية + التقاط رمز الرجوع.
//!
//! لماذا: `signInWithOAuth` في المتصفح يعيد التوجيه إلى
//! `<origin>/auth/callback`، وأصل التطبيق على ويندوز هو `http://tauri.localhost`
//! الذي لا يخدم هذا المسار ⇒ كان الدخول ينتهي بصفحة ميتة ولا تُنشأ جلسة.
//!
//! الحل: يحصل الويب على رابط التفويض من Supabase دون إعادة توجيه
//! (`skipBrowserRedirect`)، ثم يُفتح هنا في نافذة/WebView خاصة. أي انتقال إلى
//! `redirect_uri` (المُسجَّل مسبقاً في Supabase للتطبيق: `com.sakeenah.app://auth/callback`)
//! يُلتقط ويُعاد نصّه إلى الواجهة، وهناك يُستبدل الرمز بجلسة
//! (`exchangeCodeForSession`) مع نفس code_verifier الذي خزّنه Supabase في الواجهة.
//! لا تُضاف أي مفاتيح أو إعدادات جديدة على الخادم.

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const OAUTH_WINDOW: &str = "sakina-oauth";
const OPEN_TIMEOUT: Duration = Duration::from_secs(20);
const WAIT_TIMEOUT: Duration = Duration::from_secs(300);

#[tauri::command(rename_all = "camelCase")]
pub async fn oauth_sign_in(
    app: AppHandle,
    url: String,
    redirect_uri: String,
) -> Result<String, String> {
    if url.trim().is_empty() {
        return Err("رابط الدخول غير صالح.".to_string());
    }
    if redirect_uri.trim().is_empty() {
        return Err("عنوان العودة غير صالح.".to_string());
    }
    let target = url
        .trim()
        .parse::<tauri::Url>()
        .map_err(|_| "رابط الدخول غير صالح.".to_string())?;

    // نافذة سابقة معلّقة؟ أزلها حتى لا تتكدّس.
    if let Some(previous) = app.get_webview_window(OAUTH_WINDOW) {
        let _ = previous.close();
    }

    let captured: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
    let sink = captured.clone();
    let prefix = redirect_uri.trim().to_string();
    let app_for_build = app.clone();
    let (ready_tx, ready_rx) = std::sync::mpsc::channel::<Result<(), String>>();

    app.run_on_main_thread(move || {
        let built = WebviewWindowBuilder::new(&app_for_build, OAUTH_WINDOW, WebviewUrl::External(target))
            .title("تسجيل الدخول — سَكِينَة")
            .inner_size(520.0, 700.0)
            .min_inner_size(420.0, 560.0)
            .center()
            .on_navigation(move |candidate| {
                if candidate.as_str().starts_with(&prefix) {
                    if let Ok(mut slot) = sink.lock() {
                        if slot.is_none() {
                            *slot = Some(candidate.to_string());
                        }
                    }
                    // إيقاف الانتقال: الرمز التُقط، والمضيف لا يجب أن يُحمَّل.
                    return false;
                }
                true
            })
            .build()
            .map(|_| ())
            .map_err(|e| format!("تعذر فتح نافذة الدخول: {e}"));
        let _ = ready_tx.send(built);
    })
    .map_err(|e| format!("تعذر تهيئة نافذة الدخول: {e}"))?;

    ready_rx
        .recv_timeout(OPEN_TIMEOUT)
        .map_err(|_| "تعذر فتح نافذة الدخول.".to_string())??;

    let waiter = {
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let deadline = Instant::now() + WAIT_TIMEOUT;
            loop {
                if let Ok(slot) = captured.lock() {
                    if let Some(value) = slot.clone() {
                        drop(slot);
                        if let Some(window) = app.get_webview_window(OAUTH_WINDOW) {
                            let _ = window.close();
                        }
                        return Ok(value);
                    }
                }
                if Instant::now() >= deadline {
                    if let Some(window) = app.get_webview_window(OAUTH_WINDOW) {
                        let _ = window.close();
                    }
                    return Err("انتهت مهلة تسجيل الدخول.".to_string());
                }
                std::thread::sleep(Duration::from_millis(120));
            }
        })
    };

    waiter
        .await
        .map_err(|e| format!("تعذر إكمال تسجيل الدخول: {e}"))?
}
