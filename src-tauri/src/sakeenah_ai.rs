use std::io::Read;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter};

const AI_STREAM_EVENT: &str = "sakina://sakeenah-ai-stream";
const SUPABASE_AI_HOST: &str = "vmidpocwksqdvsyrvcog.supabase.co";
const SUPABASE_AI_PATH: &str = "/functions/v1/sakeenah-ai";

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum AiStreamEvent {
    Chunk { data: String },
    Complete,
    Error { message: String, status: Option<u16> },
}

fn validate_request(url: &str, api_key: &str, access_token: &str, body: &str) -> Result<(), String> {
    let parsed = reqwest::Url::parse(url).map_err(|_| "رابط خدمة Sakeenah AI غير صالح.".to_string())?;
    if parsed.scheme() != "https"
        || parsed.host_str() != Some(SUPABASE_AI_HOST)
        || parsed.path() != SUPABASE_AI_PATH
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return Err("رابط خدمة Sakeenah AI غير مسموح.".to_string());
    }
    if api_key.trim().is_empty() || api_key.len() > 4096 {
        return Err("مفتاح Supabase العام غير صالح.".to_string());
    }
    if access_token.trim().is_empty() || access_token.len() > 16_384 {
        return Err("جلسة الدخول غير صالحة.".to_string());
    }
    if body.len() > 256 * 1024 {
        return Err("بيانات طلب Sakeenah AI كبيرة جدًا.".to_string());
    }
    Ok(())
}

fn emit(app: &AppHandle, event: AiStreamEvent) {
    let _ = app.emit(AI_STREAM_EVENT, event);
}

/// Desktop-only transport for the published Supabase Edge Function.
/// The native request deliberately bypasses the WebView Origin/CORS layer;
/// it does not deploy, modify, or proxy the Edge Function itself.
#[tauri::command]
pub fn sakeenah_ai_request(
    app: AppHandle,
    url: String,
    api_key: String,
    access_token: String,
    body: String,
) -> Result<(), String> {
    validate_request(&url, &api_key, &access_token, &body)?;

    std::thread::spawn(move || {
        let client = match reqwest::blocking::Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(180))
            .build()
        {
            Ok(client) => client,
            Err(error) => {
                emit(&app, AiStreamEvent::Error { message: format!("تعذر تهيئة اتصال Sakeenah AI: {error}"), status: None });
                return;
            }
        };

        let response = match client
            .post(&url)
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .header("apikey", &api_key)
            .header(reqwest::header::AUTHORIZATION, format!("Bearer {access_token}"))
            .body(body)
            .send()
        {
            Ok(response) => response,
            Err(error) => {
                emit(&app, AiStreamEvent::Error { message: format!("تعذر الاتصال بخدمة Sakeenah AI: {error}"), status: None });
                return;
            }
        };

        let status = response.status();
        if !status.is_success() {
            let mut response = response;
            let mut error_body = String::new();
            let _ = response.take(8 * 1024).read_to_string(&mut error_body);
            let message = if error_body.trim().is_empty() {
                format!("تعذر الاتصال بخدمة Sakeenah AI (HTTP {}).", status.as_u16())
            } else {
                format!("Sakeenah AI رفض الطلب (HTTP {}): {}", status.as_u16(), error_body.trim())
            };
            emit(&app, AiStreamEvent::Error { message, status: Some(status.as_u16()) });
            return;
        }

        let mut response = response;
        let mut buffer = [0_u8; 16 * 1024];
        loop {
            match response.read(&mut buffer) {
                Ok(0) => {
                    emit(&app, AiStreamEvent::Complete);
                    return;
                }
                Ok(size) => {
                    emit(&app, AiStreamEvent::Chunk { data: String::from_utf8_lossy(&buffer[..size]).into_owned() });
                }
                Err(error) => {
                    emit(&app, AiStreamEvent::Error { message: format!("انقطع اتصال Sakeenah AI: {error}"), status: Some(status.as_u16()) });
                    return;
                }
            }
        }
    });

    Ok(())
}
