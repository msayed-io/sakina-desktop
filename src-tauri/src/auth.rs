//! مصادقة سطح المكتب — الدخول عبر **متصفح النظام** ثم عودة عبر deep link.
//!
//! لماذا: نافذة WebView داخلية لا تشارك كوكيز المستخدم ولا جلسات Google، وجوجل
//! ترفض المتصفحات المضمّنة (`disallowed_useragent`).
//!
//! الآن: يُفتح رابط التفويض في المتصفح الافتراضي، ويعود التطبيق عبر المخطّط
//! `com.sakeenah.app://auth/callback` — نفس العنوان المسجَّل مسبقًا في Supabase
//! لتطبيق أندرويد، فلا حاجة لأي مفتاح أو إعداد جديد على الخادم.
//!
//! كل خطوة تُكتب في `auth.log` داخل مجلد بيانات التطبيق، حتى يكون أي فشل
//! قابلًا للتشخيص بدليل، لا بحدس.

use std::io::Write;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_deep_link::DeepLinkExt;

/// الحدث الذي تنتظره الواجهة.
pub const OAUTH_EVENT: &str = "sakina://oauth-callback";
/// بادئة المخطّط المسجَّل في Supabase.
pub const AUTH_SCHEME: &str = "com.sakeenah.app://";
/// المخطّط نفسه (للتحقق من التسجيل).
pub const AUTH_PROTOCOL: &str = "com.sakeenah.app";

/// آخر رابط وصل + وقت وصوله (ملي ثانية منذ الحقبة).
static PENDING: Mutex<Option<(String, u128)>> = Mutex::new(None);

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

/// إخفاء الرمز قبل الكتابة في السجل.
fn mask(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut secret = false;
    for (index, ch) in raw.chars().enumerate() {
        let _ = index;
        if secret {
            if ch == '&' || ch == '#' {
                secret = false;
                out.push(ch);
                continue;
            }
            out.push('*');
            continue;
        }
        out.push(ch);
        if out.ends_with("code=") || out.ends_with("access_token=") || out.ends_with("refresh_token=") {
            secret = true;
        }
    }
    out
}

/// سجل تشخيص على القرص: `<app_data_dir>/auth.log`.
pub fn log_line(app: &AppHandle, message: &str) {
    let Ok(dir) = app.path().app_data_dir() else {
        eprintln!("auth: {message}");
        return;
    };
    let _ = std::fs::create_dir_all(&dir);
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join("auth.log"))
    {
        let _ = writeln!(file, "[{}] {}", now_ms(), message);
    }
}

/// تستدعيها الواجهة لتسجيل خطوة من جانبها في نفس الملف.
#[tauri::command]
pub fn auth_log(app: AppHandle, message: String) {
    log_line(&app, &message);
}

/// حالة التشخيص التي تعرضها شاشة الدخول عند الفشل.
#[tauri::command]
pub fn auth_diagnostics(app: AppHandle) -> serde_json::Value {
    let registered = app
        .deep_link()
        .is_registered(AUTH_PROTOCOL)
        .unwrap_or(false);
    serde_json::json!({ "protocolRegistered": registered })
}

/// تستدعيها الواجهة في بداية الانتظار أو عند الإقلاع: تُرجع الرابط المعلّق
/// فقط إن كان أحدث من `maxAgeMs` (وإلا فهو من محاولة قديمة ورمزه محروق).
#[tauri::command]
pub fn oauth_pending_url(max_age_ms: Option<u64>) -> Option<String> {
    let mut slot = PENDING.lock().ok()?;
    let Some((url, stamp)) = slot.clone() else {
        return None;
    };
    let age = now_ms().saturating_sub(stamp);
    let limit = u128::from(max_age_ms.unwrap_or(120_000));
    if age > limit {
        *slot = None;
        return None;
    }
    *slot = None;
    Some(url)
}

/// استلام رابط العودة من أي مصدر (مخطّط النظام، أو argv لنسخة ثانية).
pub fn handle_auth_url(app: &AppHandle, raw: &str) {
    if !raw.starts_with(AUTH_SCHEME) {
        log_line(app, &format!("argv/detail (not a callback): {}", mask(raw)));
        return;
    }
    if let Ok(mut slot) = PENDING.lock() {
        *slot = Some((raw.to_string(), now_ms()));
    }
    log_line(app, &format!("callback received: {}", mask(raw)));
    let _ = app.emit(OAUTH_EVENT, raw.to_string());
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// تسجيل المخطّط في النظام (ويندوز/لينكس) — يُستدعى عند الإقلاع.
pub fn ensure_protocol_registered(app: &AppHandle) {
    #[cfg(any(windows, target_os = "linux"))]
    {
        if let Err(err) = app.deep_link().register_all() {
            log_line(app, &format!("register_all failed: {err}"));
        }
    }
    let registered = app
        .deep_link()
        .is_registered(AUTH_PROTOCOL)
        .unwrap_or(false);
    log_line(
        app,
        &format!("protocol {AUTH_PROTOCOL} registered={registered}"),
    );
}

/// فتح رابط التفويض في المتصفح الافتراضي للنظام.
///
/// لا نستخدم `cmd /C start` لأن `&` في استعلام الرابط محرف خاص في cmd؛
/// `rundll32 url.dll,FileProtocolHandler` يستقبل الرابط كوسيط عادي ويفتح
/// المتصفح الافتراضي عبر ارتباط النظام.
#[tauri::command]
pub fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err("رابط غير صالح.".to_string());
    }

    #[cfg(target_os = "windows")]
    let spawned = std::process::Command::new("rundll32.exe")
        .arg("url.dll,FileProtocolHandler")
        .arg(trimmed)
        .spawn();

    #[cfg(target_os = "macos")]
    let spawned = std::process::Command::new("open").arg(trimmed).spawn();

    #[cfg(all(unix, not(target_os = "macos")))]
    let spawned = std::process::Command::new("xdg-open").arg(trimmed).spawn();

    match spawned {
        Ok(_) => {
            log_line(&app, "open_external_url: browser launched");
            Ok(())
        }
        Err(err) => {
            log_line(&app, &format!("open_external_url failed: {err}"));
            Err(format!("تعذر فتح المتصفح: {err}"))
        }
    }
}
