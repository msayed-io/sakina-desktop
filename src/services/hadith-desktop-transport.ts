/**
 * ناقل الحديث الأصلي لسطح المكتب (Tauri 2 / Rust).
 *
 * الواجهة هنا غلاف رقيق جداً حول أوامر Rust: لا تنزيل، ولا فهرسة، ولا قراءة
 * ملفات في طبقة الويب. كل العمل — التنزيل والاستكمال والتحقق من SHA-256
 * والتخزين وفتح SQLite والقراءة والبحث — يجري داخل `src-tauri/src/hadith.rs`.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export const HADITH_PROGRESS_EVENT = "hadith-download-progress";

/** هل نحن داخل غلاف Tauri على سطح المكتب؟ */
export function isDesktopHadithRuntime(): boolean {
  if (typeof window === "undefined") return false;
  const internals = (window as unknown as Record<string, unknown>)["__TAURI_INTERNALS__"];
  return Boolean(internals);
}

export interface DesktopProgressPayload {
  bookId: string;
  percent: number;
  status: string;
}

export interface DesktopInnerBook {
  id: string;
  number: number;
  title: string;
  hadithCount: number;
}

export interface DesktopChapter {
  id: string;
  number: number;
  title: string;
  hadithCount: number;
}

export interface DesktopHadith {
  bookId: string;
  bookTitle: string;
  hadithnumber: number;
  arabicnumber: string;
  chapterId: string;
  chapterTitle: string;
  text: string;
  textAvailable: boolean;
}

export const desktopHadith = {
  isDownloaded(bookId: string): Promise<{ downloaded: boolean }> {
    return invoke("hadith_is_downloaded", { bookId });
  },
  downloadBook(bookId: string, url: string, sha256: string): Promise<{ downloaded: boolean }> {
    return invoke("hadith_download_book", { bookId, url, sha256 });
  },
  deleteBook(bookId: string): Promise<{ deleted: boolean }> {
    return invoke("hadith_delete_book", { bookId });
  },
  getBooks(bookId: string): Promise<{ books: DesktopInnerBook[] }> {
    return invoke("hadith_get_books", { bookId });
  },
  getChapters(bookId: string, innerBookId = "all"): Promise<{ chapters: DesktopChapter[] }> {
    return invoke("hadith_get_chapters", { bookId, innerBookId });
  },
  getHadiths(args: {
    bookId: string;
    innerBookId?: string;
    chapterId?: string;
    page?: number;
    limit?: number;
    search?: string;
  }): Promise<{ total: number; totalPages: number; hadiths: DesktopHadith[] }> {
    return invoke("hadith_get_hadiths", args);
  },
  searchHadiths(args: { query: string; bookId?: string; limit?: number }): Promise<{ results: DesktopHadith[] }> {
    return invoke("hadith_search_hadiths", args);
  },
  async onProgress(handler: (payload: DesktopProgressPayload) => void): Promise<UnlistenFn> {
    return listen<DesktopProgressPayload>(HADITH_PROGRESS_EVENT, (event) => handler(event.payload));
  },
};
