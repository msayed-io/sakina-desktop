//! مصادقة سطح المكتب — الدخول عبر **متصفح النظام** ثم عودة عبر deep link.
//!
//! لماذا: نافذة WebView داخلية لا تشارك كوكيز المستخدم ولا جلسات Google، وجوجل
//! ترفض المتصفحات المضمّنة (`disallowed_useragent`) ⇒ كان المستخدم يُجبَر على
//! كتابة حسابه من جديد داخل نافذة فارغة، ثم تفشل العودة.
//!
//! الآن: يُفتح رابط التفويض في المتصفح الافتراضي (Chrome/Edge) حيث حسابات
//! المستخدم جاهزة، ويعود التطبيق عبر المخطّط `com.sakeenah.app://auth/callback`
//! — وهو **نفس** العنوان المسجَّل مسبقًا في Supabase لتطبيق أندرويد، فلا حاجة
//! لأي مفتاح أو إعداد جديد على الخادم.
//!
//! المخطّط يُسجَّل في ويندوز عند أول تشغيل (`register_all`، في HKCU بلا صلاحيات
//! إدارية)، و`single-instance` يسلّم الرابط للنسخة العاملة بدل فتح نسخة ثانية.

use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};

/// الحدث الذي تنتظره الواجهة.
pub const OAUTH_EVENT: &str = "sakina://oauth-callback";
/// بادئة المخطّط المسجَّل في Supabase.
pub const AUTH_SCHEME: &str = "com.sakeenah.app://";

/// آخر رابط وصل — يُسلَّم مرة واحدة للواجهة (حتى لو وصل قبل جاهزية المستمع).
static PENDING: Mutex<Option<String>> = Mutex::new(None);

/// تستدعيها الواجهة في بداية الانتظار: تُرجع أي رابط وصل قبل تسجيل المستمع.
#[tauri::command]
pub fn oauth_pending_url() -> Option<String> {
    PENDING.lock().ok().and_then(|mut slot| slot.take())
}

/// استلام رابط العودة من أي مصدر (مخطّط النظام، أو argv لنسخة ثانية).
pub fn handle_auth_url(app: &AppHandle, raw: &str) {
    if !raw.starts_with(AUTH_SCHEME) {
        return;
    }
    if let Ok(mut slot) = PENDING.lock() {
        *slot = Some(raw.to_string());
    }
    let _ = app.emit(OAUTH_EVENT, raw.to_string());
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// فتح رابط التفويض في المتصفح الافتراضي للنظام.
///
/// لا نستخدم `cmd /C start` لأن `&` في استعلام الرابط محرف خاص في cmd؛
/// `rundll32 url.dll,FileProtocolHandler` يستقبل الرابط كوسيط عادي ويفتح
/// المتصفح الافتراضي عبر ارتباط النظام.
#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err("رابط غير صالح.".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32.exe")
            .arg("url.dll,FileProtocolHandler")
            .arg(trimmed)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("تعذر فتح المتصفح: {e}"))
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(trimmed)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("تعذر فتح المتصفح: {e}"))
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(trimmed)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("تعذر فتح المتصفح: {e}"))
    }
}
