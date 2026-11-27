//! طبقة الحديث الأصلية لسطح المكتب (Rust) — نقل حرفي لسلوك
//! `HadithNativePlugin.kt` من تطبيق أندرويد إلى Tauri 2.
//!
//! الملكية كاملة للطبقة الأصلية: التنزيل، الاستكمال (Range/`.part`)، التحقق من
//! البصمة (SHA-256)، التخزين على القرص، وفكّ SQLite والقراءة والبحث.
//! طبقة الويب مستمع فقط — لا تنزيل ولا فهرسة ولا قراءة ملفات من هناك.
//!
//! القواعد (كما في المصدر الأصلي، دون تغيير):
//!   books(id INTEGER PK, book_number INTEGER, title_ar TEXT)
//!   chapters(id INTEGER PK, book_id INTEGER, chapter_number INTEGER, title_ar TEXT)
//!   hadiths(id INTEGER PK, book_id INTEGER, chapter_id INTEGER,
//!           hadith_number TEXT, text_tashkeel TEXT, text_plain TEXT)
//!
//! هذا الملف مستقل تماماً عن Tauri: يمكن تصريفه واختباره في أي مكان.
//! الأوامر الرقيقة (مسار + بثّ تقدّم) في `mod.rs`.

use std::collections::HashSet;
use std::fs::{self, File, OpenOptions};
use std::io::{BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
use sha2::{Digest, Sha256};

/// حدث تقدّم التنزيل (نفس الاسم الذي تستمع إليه الواجهة).
pub const PROGRESS_EVENT: &str = "hadith-download-progress";

const CHUNK: usize = 64 * 1024;

/* ───────────────────────────── المخزن ──────────────────────────────── */

/// مجلد الكتب: `<app data>/hadith` — مقابل `context.filesDir/hadith` في أندرويد.
#[derive(Clone, Debug)]
pub struct Store {
    root: PathBuf,
}

impl Store {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    #[allow(dead_code)]
    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn ensure(&self) -> Result<(), String> {
        fs::create_dir_all(&self.root).map_err(|e| format!("تعذر تجهيز مجلد الحديث: {e}"))
    }

    fn db_path(&self, book_id: &str) -> PathBuf {
        self.root.join(format!("{book_id}.db"))
    }

    fn part_path(&self, book_id: &str) -> PathBuf {
        self.root.join(format!("{book_id}.db.part"))
    }

    pub fn is_downloaded(&self, book_id: &str) -> bool {
        self.db_path(book_id).exists()
    }

    pub fn open(&self, book_id: &str) -> Result<Connection, String> {
        let path = self.db_path(book_id);
        if !path.exists() {
            return Err("الكتاب غير منزّل على هذا الجهاز".to_string());
        }
        Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|e| format!("تعذر فتح قاعدة الكتاب: {e}"))
    }

    /// أسماء الكتب المنزّلة (مرتّبة) — مقابل `root.listFiles { extension == "db" }`.
    fn downloaded_ids(&self) -> Result<Vec<String>, String> {
        let mut found: Vec<String> = Vec::new();
        let entries = fs::read_dir(&self.root).map_err(|e| format!("تعذر قراءة مكتبة الحديث: {e}"))?;
        for entry in entries {
            let path = entry.map_err(|e| format!("تعذر قراءة مكتبة الحديث: {e}"))?.path();
            if path.extension().and_then(|e| e.to_str()) == Some("db") {
                if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                    found.push(stem.to_string());
                }
            }
        }
        found.sort();
        Ok(found)
    }
}

/* ───────────────────────────── الأنواع ─────────────────────────────── */

#[derive(Serialize)]
pub struct DownloadedResult {
    pub downloaded: bool,
}

#[derive(Serialize)]
pub struct DeletedResult {
    pub deleted: bool,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct InnerBookRow {
    pub id: String,
    pub number: i64,
    pub title: String,
    pub hadith_count: i64,
}

#[derive(Serialize)]
pub struct BooksResult {
    pub books: Vec<InnerBookRow>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ChapterRow {
    pub id: String,
    pub number: i64,
    pub title: String,
    pub hadith_count: i64,
}

#[derive(Serialize)]
pub struct ChaptersResult {
    pub chapters: Vec<ChapterRow>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct HadithRow {
    pub book_id: String,
    pub book_title: String,
    pub hadithnumber: i64,
    pub arabicnumber: String,
    pub chapter_id: String,
    pub chapter_title: String,
    pub text: String,
    pub text_available: bool,
    /// النص بلا تشكيل — للبحث فقط، ولا يُرسل للواجهة (نفس عقد أندرويد).
    #[serde(skip)]
    pub plain: String,
}

impl HadithRow {
    /// نفس شرط `readHadiths` في Kotlin: الرقم، النص بلا تشكيل، النص المشكَّل، عنوان الباب.
    fn matches(&self, needle: &str) -> bool {
        self.hadithnumber.to_string().contains(needle)
            || self.arabicnumber.to_lowercase().contains(needle)
            || self.plain.to_lowercase().contains(needle)
            || self.text.to_lowercase().contains(needle)
            || self.chapter_title.to_lowercase().contains(needle)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HadithsResult {
    pub total: i64,
    pub total_pages: i64,
    pub hadiths: Vec<HadithRow>,
}

#[derive(Serialize)]
pub struct SearchResult {
    pub results: Vec<HadithRow>,
}

/* ───────────────────────── استعلامات القراءة ────────────────────────── */

pub fn read_books(conn: &Connection) -> Result<Vec<InnerBookRow>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT b.id, b.book_number, b.title_ar, COUNT(h.id) \
             FROM books b LEFT JOIN hadiths h ON h.book_id = b.id \
             GROUP BY b.id, b.book_number, b.title_ar \
             ORDER BY b.book_number, b.id",
        )
        .map_err(|e| format!("تعذر قراءة كتب المصدر: {e}"))?;
    let rows = stmt
        .query_map([], |row| {
            Ok(InnerBookRow {
                id: row.get::<_, i64>(0)?.to_string(),
                number: row.get::<_, i64>(1)?,
                title: row.get::<_, String>(2)?,
                hadith_count: row.get::<_, i64>(3)?,
            })
        })
        .map_err(|e| format!("تعذر قراءة كتب المصدر: {e}"))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("تعذر قراءة كتب المصدر: {e}"))?;
    Ok(rows)
}

pub fn read_chapters(conn: &Connection, inner_book_id: &str) -> Result<Vec<ChapterRow>, String> {
    let sql = "SELECT id, chapter_number, title_ar, \
               (SELECT COUNT(*) FROM hadiths h WHERE h.chapter_id = chapters.id) \
               FROM chapters"
        .to_string()
        + if inner_book_id == "all" {
            " ORDER BY chapter_number, id"
        } else {
            " WHERE book_id = ?1 ORDER BY chapter_number, id"
        };
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| format!("تعذر قراءة أبواب الكتاب: {e}"))?;
    let map = |row: &rusqlite::Row<'_>| {
        Ok(ChapterRow {
            id: row.get::<_, i64>(0)?.to_string(),
            number: row.get::<_, i64>(1)?,
            title: row.get::<_, String>(2)?,
            hadith_count: row.get::<_, i64>(3)?,
        })
    };
    let collected = if inner_book_id == "all" {
        stmt.query_map([], map)
    } else {
        stmt.query_map([inner_book_id], map)
    }
    .map_err(|e| format!("تعذر قراءة أبواب الكتاب: {e}"))?
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("تعذر قراءة أبواب الكتاب: {e}"))?;
    Ok(collected)
}

/// شرط التصفية المشترك (نفس ترتيب Kotlin: الكتاب الفرعي ثم الباب).
fn where_clause(inner_book_id: &str, chapter_id: &str) -> (String, Vec<String>) {
    let mut args: Vec<String> = Vec::new();
    let mut parts: Vec<String> = Vec::new();
    if inner_book_id != "all" {
        parts.push("h.book_id = ?".to_string());
        args.push(inner_book_id.to_string());
    }
    if chapter_id != "all" {
        parts.push("h.chapter_id = ?".to_string());
        args.push(chapter_id.to_string());
    }
    let sql = if parts.is_empty() {
        String::new()
    } else {
        format!(" WHERE {}", parts.join(" AND "))
    };
    (sql, args)
}

const SELECT_HADITHS: &str = "SELECT h.hadith_number, h.text_tashkeel, h.text_plain, h.chapter_id, \
     c.title_ar, b.title_ar FROM hadiths h \
     JOIN chapters c ON c.id = h.chapter_id JOIN books b ON b.id = h.book_id";

fn map_hadith(row: &rusqlite::Row<'_>, book_id: &str) -> rusqlite::Result<HadithRow> {
    let number: String = row.get(0)?;
    let tashkeel: String = row.get(1)?;
    let plain: String = row.get(2).unwrap_or_default();
    Ok(HadithRow {
        book_id: book_id.to_string(),
        book_title: row.get(5)?,
        hadithnumber: number.parse::<i64>().unwrap_or(0),
        arabicnumber: number,
        chapter_id: row.get::<_, i64>(3)?.to_string(),
        chapter_title: row.get(4)?,
        text_available: !tashkeel.trim().is_empty(),
        text: tashkeel,
        plain,
    })
}

/// كل الأحاديث المطابقة للتصفية (مع البحث النصي إن وُجد) — نظير `readHadiths`.
fn read_hadiths(
    conn: &Connection,
    book_id: &str,
    inner_book_id: &str,
    chapter_id: &str,
    search: &str,
) -> Result<Vec<HadithRow>, String> {
    let (where_sql, args) = where_clause(inner_book_id, chapter_id);
    let sql = format!("{SELECT_HADITHS}{where_sql} ORDER BY h.id");
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| format!("تعذر قراءة الأحاديث: {e}"))?;
    let mut rows = stmt
        .query(rusqlite::params_from_iter(args.iter()))
        .map_err(|e| format!("تعذر قراءة الأحاديث: {e}"))?;
    let needle = search.to_lowercase();
    let mut out: Vec<HadithRow> = Vec::new();
    while let Some(row) = rows.next().map_err(|e| format!("تعذر قراءة الأحاديث: {e}"))? {
        let item = map_hadith(row, book_id).map_err(|e| format!("تعذر قراءة الأحاديث: {e}"))?;
        if !needle.is_empty() && !item.matches(&needle) {
            continue;
        }
        out.push(item);
    }
    Ok(out)
}

pub fn page_of(store: &Store, book_id: &str, inner: &str, chapter: &str, page: i64, limit: i64, search: &str) -> Result<HadithsResult, String> {
    let conn = store.open(book_id)?;
    if search.trim().is_empty() {
        // مسار سريع: عدّ + صفحة من SQLite مباشرة (نفس الشرط ونفس الترتيب).
        let (where_sql, args) = where_clause(inner, chapter);
        let total: i64 = conn
            .query_row(
                &format!("SELECT COUNT(*) FROM hadiths h{where_sql}"),
                rusqlite::params_from_iter(args.iter()),
                |row| row.get(0),
            )
            .map_err(|e| format!("تعذر قراءة الأحاديث: {e}"))?;
        let mut bound: Vec<rusqlite::types::Value> = args
            .iter()
            .map(|v| rusqlite::types::Value::Text(v.clone()))
            .collect();
        bound.push(rusqlite::types::Value::Integer(limit));
        bound.push(rusqlite::types::Value::Integer((page - 1) * limit));
        let mut stmt = conn
            .prepare(&format!("{SELECT_HADITHS}{where_sql} ORDER BY h.id LIMIT ? OFFSET ?"))
            .map_err(|e| format!("تعذر قراءة الأحاديث: {e}"))?;
        let hadiths = stmt
            .query_map(rusqlite::params_from_iter(bound.iter()), |row| map_hadith(row, book_id))
            .map_err(|e| format!("تعذر قراءة الأحاديث: {e}"))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("تعذر قراءة الأحاديث: {e}"))?;
        return Ok(HadithsResult {
            total,
            total_pages: (total + limit - 1) / limit.max(1),
            hadiths,
        });
    }

    let all = read_hadiths(&conn, book_id, inner, chapter, search)?;
    let total = all.len() as i64;
    let start = (((page - 1) * limit) as usize).min(all.len());
    Ok(HadithsResult {
        total,
        total_pages: (total + limit - 1) / limit.max(1),
        hadiths: all.into_iter().skip(start).take(limit as usize).collect(),
    })
}

pub fn search_everywhere(store: &Store, needle: &str, scope: &str, max: usize) -> Result<Vec<HadithRow>, String> {
    let ids = if scope == "all" {
        store.downloaded_ids()?
    } else {
        vec![scope.to_string()]
    };
    let mut results: Vec<HadithRow> = Vec::new();
    for id in ids {
        if results.len() >= max {
            break;
        }
        let conn = store.open(&id)?;
        for row in read_hadiths(&conn, &id, "all", "all", needle)? {
            if results.len() >= max {
                break;
            }
            results.push(row);
        }
    }
    Ok(results)
}

/* ───────────────────────────── التنزيل ─────────────────────────────── */

fn sha256_of(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|e| format!("تعذر قراءة الملف المؤقت: {e}"))?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; CHUNK];
    loop {
        let n = file
            .read(&mut buffer)
            .map_err(|e| format!("تعذر قراءة الملف المؤقت: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buffer[..n]);
    }
    Ok(hasher.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

pub struct DownloadOutcome {
    pub ok: bool,
    pub message: Option<String>,
}

fn fail(message: impl Into<String>) -> DownloadOutcome {
    DownloadOutcome { ok: false, message: Some(message.into()) }
}

/// التنزيل الفعلي: استكمال بـ Range على `.part`، تحقّق SHA-256، ثم تسمية نهائية.
/// `cancelled` يُستدعى بين كل قطعة — الإلغاء يُلغي الملف الجزئي كما في الأصل.
pub fn download(
    store: &Store,
    book_id: &str,
    url: &str,
    expected_sha: &str,
    on_progress: &dyn Fn(u32, &str),
    cancelled: &dyn Fn() -> bool,
) -> DownloadOutcome {
    if let Err(err) = store.ensure() {
        return fail(err);
    }
    let target = store.db_path(book_id);
    let partial = store.part_path(book_id);

    let existing = fs::metadata(&partial).map(|m| m.len()).unwrap_or(0);
    let client = match reqwest::blocking::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        // سقف عام للطلب كامل (وليس لكل قراءة): كتب الحديث حتى ~40MB،
        // فلا يُقطع تنزيل بطيء، ولا يبقى طلب معلّقاً للأبد.
        .timeout(Duration::from_secs(30 * 60))
        .user_agent(concat!("SakinaDesktop/", env!("CARGO_PKG_VERSION")))
        .build()
    {
        Ok(client) => client,
        Err(e) => {
            let message = format!("تعذر تهيئة الاتصال: {e}");
            on_progress(0, &message);
            return fail(message);
        }
    };

    let mut request = client.get(url);
    if existing > 0 {
        request = request.header(reqwest::header::RANGE, format!("bytes={existing}-"));
    }
    let response = match request.send() {
        Ok(response) => response,
        Err(e) => {
            let message = format!("تعذر تنزيل الكتاب: {e}");
            on_progress(0, &message);
            return fail(message);
        }
    };

    let status = response.status();
    if !(status.is_success() || status == reqwest::StatusCode::PARTIAL_CONTENT) {
        let message = format!("تعذر تنزيل الكتاب (رمز {})", status.as_u16());
        on_progress(0, &message);
        return fail(message);
    }

    // استكمال فقط عند رد 206 فعلي، وإلا نبدأ من الصفر (نفس سلوك الأصل).
    let append = existing > 0 && status == reqwest::StatusCode::PARTIAL_CONTENT;
    if !append && partial.exists() {
        let _ = fs::remove_file(&partial);
    }
    let base = if append { existing } else { 0 };
    let total = base + response.content_length().unwrap_or(0);
    let start_percent = if total > 0 { ((base * 100) / total) as u32 } else { 0 };
    on_progress(start_percent, "جارٍ تنزيل الكتاب");

    let mut writer = match OpenOptions::new()
        .create(true)
        .write(true)
        .append(append)
        .truncate(!append)
        .open(&partial)
    {
        Ok(file) => BufWriter::new(file),
        Err(e) => {
            let message = format!("تعذر حفظ الكتاب: {e}");
            on_progress(0, &message);
            return fail(message);
        }
    };

    let mut copied = base;
    let mut last_percent = start_percent;
    let mut reader = response;
    let mut buffer = vec![0u8; CHUNK];
    loop {
        if cancelled() {
            drop(writer);
            let _ = fs::remove_file(&partial);
            let message = "تم إيقاف تنزيل الكتاب".to_string();
            on_progress(0, &message);
            return fail(message);
        }
        let n = match reader.read(&mut buffer) {
            Ok(0) => break,
            Ok(n) => n,
            Err(e) => {
                drop(writer);
                let message = format!("انقطع التنزيل: {e}");
                on_progress(0, &message);
                return fail(message);
            }
        };
        if let Err(e) = writer.write_all(&buffer[..n]) {
            drop(writer);
            let message = format!("تعذر حفظ الكتاب: {e}");
            on_progress(0, &message);
            return fail(message);
        }
        copied += n as u64;
        if total > 0 {
            let percent = (((copied * 100) / total) as u32).min(99);
            if percent != last_percent {
                last_percent = percent;
                on_progress(percent, "جارٍ تنزيل الكتاب");
            }
        }
    }
    if let Err(e) = writer.flush() {
        let message = format!("تعذر حفظ الكتاب: {e}");
        on_progress(0, &message);
        return fail(message);
    }
    drop(writer);

    on_progress(100, "جارٍ تجهيز الكتاب");

    let actual = match sha256_of(&partial) {
        Ok(hash) => hash,
        Err(message) => return fail(message),
    };
    if !actual.eq_ignore_ascii_case(expected_sha) {
        let _ = fs::remove_file(&partial);
        let message = "تعذر التحقق من سلامة الكتاب".to_string();
        on_progress(0, &message);
        return fail(message);
    }

    if fs::rename(&partial, &target).is_err() {
        // على ويندوز يفشل الاستبدال لو كان الملف موجوداً.
        let _ = fs::remove_file(&target);
        if let Err(e) = fs::rename(&partial, &target) {
            let message = format!("تعذر حفظ الكتاب: {e}");
            on_progress(0, &message);
            return fail(message);
        }
    }

    DownloadOutcome { ok: true, message: None }
}

pub fn delete(store: &Store, book_id: &str) -> DeletedResult {
    let target = store.db_path(book_id);
    let _ = fs::remove_file(&target);
    let _ = fs::remove_file(store.part_path(book_id));
    DeletedResult { deleted: !target.exists() }
}

/* ───────────────────── الحالة المشتركة (إلغاء / تشغيل) ─────────────── */

fn cancelled_set() -> &'static Mutex<HashSet<String>> {
    static SET: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
    SET.get_or_init(|| Mutex::new(HashSet::new()))
}

fn running_set() -> &'static Mutex<HashSet<String>> {
    static SET: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
    SET.get_or_init(|| Mutex::new(HashSet::new()))
}

pub fn is_cancelled(book_id: &str) -> bool {
    cancelled_set().lock().map(|set| set.contains(book_id)).unwrap_or(false)
}

pub fn clear_cancel(book_id: &str) {
    if let Ok(mut set) = cancelled_set().lock() {
        set.remove(book_id);
    }
}

pub fn mark_cancelled(book_id: &str) {
    if let Ok(mut set) = cancelled_set().lock() {
        set.insert(book_id.to_string());
    }
}

/// `true` لو أُضيف الآن (أي لا يوجد تنزيل جارٍ لنفس الكتاب).
pub fn claim(book_id: &str) -> bool {
    match running_set().lock() {
        Ok(mut set) => set.insert(book_id.to_string()),
        Err(_) => true,
    }
}

pub fn release(book_id: &str) {
    if let Ok(mut set) = running_set().lock() {
        set.remove(book_id);
    }
}

/* ───────────────────────────── الاختبارات ──────────────────────────── */

#[cfg(test)]
mod tests {
    use super::*;

    const MALIK_URL: &str =
        "https://github.com/msayed-io/sakina-hadith-data/releases/download/v1.0.0/sakina_malik.db";
    const MALIK_SHA: &str = "34bee79b54d750a781bb4df3fd2b3584101def986037ddf9d13e4862242b04bd";

    fn temp_store() -> Store {
        let dir = std::env::temp_dir().join(format!("sakina-hadith-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        Store::new(dir)
    }

    fn no_cancel() -> bool { false }

    #[test]
    fn download_verify_and_read_offline() {
        let store = temp_store();
        let noop = |_: u32, _: &str| {};
        let outcome = download(&store, "malik", MALIK_URL, MALIK_SHA, &noop, &no_cancel);
        assert!(outcome.ok, "download failed: {:?}", outcome.message);
        assert!(store.is_downloaded("malik"));

        // القراءة تعمل من الملف المحلي دون شبكة.
        let conn = store.open("malik").expect("open db");
        let books = read_books(&conn).expect("books");
        assert!(!books.is_empty(), "inner books must not be empty");
        let chapters = read_chapters(&conn, "all").expect("chapters");
        assert!(!chapters.is_empty());

        let page = page_of(&store, "malik", "all", "all", 1, 20, "").expect("page");
        assert_eq!(page.total, 1821, "malik total hadiths");
        assert_eq!(page.hadiths.len(), 20);
        assert_eq!(page.total_pages, (1821 + 19) / 20);
        assert!(!page.hadiths[0].text.is_empty());
        assert!(page.hadiths[0].text_available);

        // تصفية بالباب
        let chapter_id = page.hadiths[0].chapter_id.clone();
        let filtered = page_of(&store, "malik", "all", &chapter_id, 1, 100, "").expect("filtered");
        assert!(filtered.total > 0 && filtered.total < 1821);

        // بحث داخل Rust — على النص بلا تشكيل (إملاء المصدر: الصلاه)
        let hits = search_everywhere(&store, "الصلاه", "all", 40).expect("search");
        assert!(!hits.is_empty(), "search must find results in text_plain");
        assert!(hits.len() <= 40);
        // بحث على النص المشكَّل أيضاً (نفس شرط الأصل: plain + tashkeel + الباب + الرقم).
        // نأخذ كلمة فعلية من النص المشكَّل حتى لا يعتمد الاختبار على إملاء محدَّد.
        let token = page.hadiths[0]
            .text
            .split_whitespace()
            .find(|w| w.chars().count() > 6)
            .expect("a voweled token")
            .to_string();
        let with_tashkeel = search_everywhere(&store, &token, "all", 5).expect("search tashkeel");
        assert!(!with_tashkeel.is_empty(), "search must also match the voweled text");
        // البحث برقم الحديث
        let by_number = search_everywhere(&store, "17", "all", 40).expect("search number");
        assert!(!by_number.is_empty(), "search must match hadith numbers");

        // حذف
        let deleted = delete(&store, "malik");
        assert!(deleted.deleted);
        assert!(!store.is_downloaded("malik"));
        let _ = fs::remove_dir_all(store.root());
    }

    #[test]
    fn resumes_from_partial_and_rejects_bad_hash() {
        let store = temp_store();
        store.ensure().unwrap();
        let partial = store.part_path("malik");

        // نصف الملف مسبقاً في .part → يجب أن يُستكمل بطلب Range.
        let client = reqwest::blocking::Client::new();
        let head = client
            .get(MALIK_URL)
            .header(reqwest::header::RANGE, "bytes=0-1048575")
            .send()
            .expect("head request");
        let chunk = head.bytes().expect("bytes");
        fs::write(&partial, &chunk).unwrap();
        assert_eq!(fs::metadata(&partial).unwrap().len(), 1048576);

        let noop = |_: u32, _: &str| {};
        let outcome = download(&store, "malik", MALIK_URL, MALIK_SHA, &noop, &no_cancel);
        assert!(outcome.ok, "resume failed: {:?}", outcome.message);
        let actual = sha256_of(&store.db_path("malik")).unwrap();
        assert_eq!(actual, MALIK_SHA, "resumed file must match the published hash");

        // بصمة خاطئة → يُرفض ويُحذف الجزئي.
        let _ = fs::remove_file(store.db_path("malik"));
        let bad = download(&store, "malik", MALIK_URL, "deadbeef", &noop, &no_cancel);
        assert!(!bad.ok);
        assert!(!store.is_downloaded("malik"));
        assert!(!partial.exists(), "hash mismatch must delete the partial file");
        let _ = fs::remove_dir_all(store.root());
    }

    #[test]
    fn cancel_stops_download_and_cleans_partial() {
        let store = temp_store();
        let outcome = {
            let cancel_now = || true; // إلغاء فوري عند أول قطعة
            download(&store, "malik", MALIK_URL, MALIK_SHA, &|_, _| {}, &cancel_now)
        };
        assert!(!outcome.ok);
        assert!(!store.is_downloaded("malik"));
        assert!(!store.part_path("malik").exists(), "cancelled download keeps no partial");
        let _ = fs::remove_dir_all(store.root());
    }

    #[test]
    fn page_fast_path_matches_scan_path() {
        // نفس الشرط والترتيب: الصفحة المسرّعة = الصفحة المبنية على المسح الكامل.
        let store = temp_store();
        let noop = |_: u32, _: &str| {};
        assert!(download(&store, "malik", MALIK_URL, MALIK_SHA, &noop, &no_cancel).ok);
        let fast = page_of(&store, "malik", "all", "all", 3, 20, "").unwrap();
        let conn = store.open("malik").unwrap();
        let scanned = read_hadiths(&conn, "malik", "all", "all", "").unwrap();
        let slice: Vec<&HadithRow> = scanned.iter().skip(40).take(20).collect();
        assert_eq!(fast.total, scanned.len() as i64);
        for (a, b) in fast.hadiths.iter().zip(slice.iter()) {
            assert_eq!(a.hadithnumber, b.hadithnumber);
            assert_eq!(a.text, b.text);
        }
        let _ = fs::remove_dir_all(store.root());
    }
}
