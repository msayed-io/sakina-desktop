//! أوامر Tauri لطبقة الحديث — غلاف رقيق حول `core` (الملكية للمنطق هناك).
use tauri::{AppHandle, Emitter, Manager};

pub mod core;

pub use core::PROGRESS_EVENT;

use core::{
    claim, clear_cancel, delete, download, is_cancelled, mark_cancelled, page_of, read_books,
    read_chapters, release, search_everywhere, BooksResult, ChaptersResult, DeletedResult,
    DownloadOutcome, DownloadedResult, HadithsResult, SearchResult, Store,
};

fn store_for(app: &AppHandle) -> Result<Store, String> {
    let root = app
        .path()
        .app_data_dir()
        .map_err(|_| "تعذر تحديد مجلد بيانات التطبيق".to_string())?
        .join("hadith");
    let store = Store::new(root);
    store.ensure()?;
    Ok(store)
}



fn require_book(book_id: &str) -> Result<(), String> {
    if book_id.trim().is_empty() {
        Err("معرّف المصدر غير صالح".to_string())
    } else {
        Ok(())
    }
}

fn emit_progress(app: &AppHandle, book_id: &str, percent: u32, status: &str) {
    let _ = app.emit(
        PROGRESS_EVENT,
        serde_json::json!({ "bookId": book_id, "percent": percent, "status": status }),
    );
}

#[tauri::command(rename_all = "camelCase")]
pub fn hadith_is_downloaded(app: AppHandle, book_id: String) -> Result<DownloadedResult, String> {
    require_book(&book_id)?;
    Ok(DownloadedResult { downloaded: store_for(&app)?.is_downloaded(&book_id) })
}

#[tauri::command(rename_all = "camelCase")]
pub fn hadith_delete_book(app: AppHandle, book_id: String) -> Result<DeletedResult, String> {
    require_book(&book_id)?;
    // إشعار خيط التنزيل بالتوقف (ويندوز لا يسمح بحذف ملف مفتوح).
    mark_cancelled(&book_id);
    Ok(delete(&store_for(&app)?, &book_id))
}

#[tauri::command(rename_all = "camelCase")]
pub async fn hadith_download_book(
    app: AppHandle,
    book_id: String,
    url: String,
    sha256: String,
) -> Result<DownloadedResult, String> {
    require_book(&book_id)?;
    if url.trim().is_empty() {
        return Err("رابط المصدر غير صالح".to_string());
    }
    if sha256.trim().is_empty() {
        return Err("بصمة المصدر غير صالحة".to_string());
    }
    let store = store_for(&app)?;
    clear_cancel(&book_id);
    if !claim(&book_id) {
        return Err("هذا الكتاب قيد التنزيل بالفعل".to_string());
    }

    let expected = sha256.to_lowercase();
    let url = url.trim().to_string();
    let id = book_id.clone();
    let handle = app.clone();

    let outcome = tauri::async_runtime::spawn_blocking(move || {
        let report = |percent: u32, status: &str| emit_progress(&handle, &id, percent, status);
        let guard = || is_cancelled(&id);
        download(&store, &id, &url, &expected, &report, &guard)
    })
    .await
    .map_err(|e| format!("تعذر تنزيل الكتاب: {e}"));

    release(&book_id);
    match outcome {
        Ok(DownloadOutcome { ok: true, .. }) => {
            emit_progress(&app, &book_id, 100, "تم تجهيز الكتاب للقراءة");
            Ok(DownloadedResult { downloaded: true })
        }
        Ok(DownloadOutcome { ok: false, message }) => {
            clear_cancel(&book_id);
            Err(message.unwrap_or_else(|| "تعذر تنزيل الكتاب".to_string()))
        }
        Err(message) => {
            clear_cancel(&book_id);
            Err(message)
        }
    }
}

#[tauri::command(rename_all = "camelCase")]
pub async fn hadith_get_books(app: AppHandle, book_id: String) -> Result<BooksResult, String> {
    require_book(&book_id)?;
    let store = store_for(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let conn = store.open(&book_id)?;
        Ok::<BooksResult, String>(BooksResult { books: read_books(&conn)? })
    })
    .await
    .map_err(|e| format!("تعذر قراءة كتب المصدر: {e}"))?
}

#[tauri::command(rename_all = "camelCase")]
pub async fn hadith_get_chapters(
    app: AppHandle,
    book_id: String,
    inner_book_id: Option<String>,
) -> Result<ChaptersResult, String> {
    require_book(&book_id)?;
    let inner = inner_book_id.unwrap_or_else(|| "all".to_string());
    let store = store_for(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let conn = store.open(&book_id)?;
        Ok::<ChaptersResult, String>(ChaptersResult { chapters: read_chapters(&conn, &inner)? })
    })
    .await
    .map_err(|e| format!("تعذر قراءة أبواب الكتاب: {e}"))?
}

#[tauri::command(rename_all = "camelCase")]
pub async fn hadith_get_hadiths(
    app: AppHandle,
    book_id: String,
    inner_book_id: Option<String>,
    chapter_id: Option<String>,
    page: Option<i64>,
    limit: Option<i64>,
    search: Option<String>,
) -> Result<HadithsResult, String> {
    require_book(&book_id)?;
    let inner = inner_book_id.unwrap_or_else(|| "all".to_string());
    let chapter = chapter_id.unwrap_or_else(|| "all".to_string());
    let page = page.unwrap_or(1).max(1);
    let limit = limit.unwrap_or(20).clamp(1, 100_000);
    let query = search.unwrap_or_default();
    let store = store_for(&app)?;
    tauri::async_runtime::spawn_blocking(move || page_of(&store, &book_id, &inner, &chapter, page, limit, &query))
        .await
        .map_err(|e| format!("تعذر قراءة الأحاديث: {e}"))?
}

#[tauri::command(rename_all = "camelCase")]
pub async fn hadith_search_hadiths(
    app: AppHandle,
    query: String,
    book_id: Option<String>,
    limit: Option<i64>,
) -> Result<SearchResult, String> {
    let needle = query.trim().to_string();
    let scope = book_id.unwrap_or_else(|| "all".to_string());
    let max = limit.unwrap_or(40).max(1) as usize;
    let store = store_for(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        Ok::<SearchResult, String>(SearchResult { results: search_everywhere(&store, &needle, &scope, max)? })
    })
    .await
    .map_err(|e| format!("تعذر البحث في الأحاديث: {e}"))?
}

