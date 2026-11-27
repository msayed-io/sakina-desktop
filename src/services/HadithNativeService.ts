import { Capacitor, registerPlugin } from "@/services/platform";
import type { HadithBookInfo, HadithChapter, HadithInnerBook, HadithItem } from "../types/hadith.types";
import { desktopHadith, isDesktopHadithRuntime } from "./hadith-desktop-transport";

export type NativeProgress = { bookId: string; percent: number; status: string };
export interface HadithNativePlugin {
  isDownloaded(options: { bookId: string }): Promise<{ downloaded: boolean }>;
  downloadBook(options: { bookId: string; url: string; sha256: string }): Promise<{ downloaded: boolean }>;
  deleteBook(options: { bookId: string }): Promise<{ deleted: boolean }>;
  getBooks(options: { bookId: string }): Promise<{ books: HadithInnerBook[] }>;
  getChapters(options: { bookId: string; innerBookId?: string }): Promise<{ chapters: HadithChapter[] }>;
  getHadiths(options: { bookId: string; innerBookId?: string; chapterId?: string; page?: number; limit?: number; search?: string }): Promise<{ total: number; totalPages: number; hadiths: HadithItem[] }>;
  searchHadiths(options: { query: string; bookId?: string; limit?: number }): Promise<{ results: HadithItem[] }>;
  addListener(eventName: "downloadProgress", listener: (event: NativeProgress) => void): Promise<{ remove: () => Promise<void> }>;
}

export const HadithNative = registerPlugin<HadithNativePlugin>("HadithNative");

/**
 * مساران أصليان، نفس العقد تماماً:
 *  • سطح المكتب (Tauri/Rust) — `hadith.rs` هو المنفّذ الوحيد.
 *  • أندرويد (Capacitor) — `HadithNativePlugin.kt` كما هو دون تغيير.
 * طبقة الويب مستمع فقط في الحالتين.
 */
const isNative = () => isDesktopHadithRuntime() || Capacitor.isNativePlatform();

/** توحيد رفض Rust (نص) إلى Error حتى تُعرض رسالته في الواجهة. */
const asError = (error: unknown, fallback: string): Error =>
  error instanceof Error ? error : new Error(typeof error === "string" && error.trim() ? error : fallback);

export const HadithNativeService = {
  isNative,
  async isBookDownloaded(bookId: string): Promise<boolean> {
    if (isDesktopHadithRuntime()) {
      try {
        return (await desktopHadith.isDownloaded(bookId)).downloaded;
      } catch {
        return false;
      }
    }
    if (!Capacitor.isNativePlatform()) return false;
    return (await HadithNative.isDownloaded({ bookId })).downloaded;
  },
  async getDownloadStats(books: HadithBookInfo[]): Promise<Record<string, boolean>> {
    const entries = await Promise.all(books.map(async (book) => [book.id, await this.isBookDownloaded(book.id)] as const));
    return Object.fromEntries(entries);
  },
  async downloadBook(book: HadithBookInfo, onProgress: (percent: number, status: string) => void): Promise<void> {
    if (isDesktopHadithRuntime()) {
      const unlisten = await desktopHadith.onProgress((payload) => {
        if (payload.bookId === book.id) onProgress(payload.percent, payload.status);
      });
      try {
        await desktopHadith.downloadBook(book.id, book.downloadUrl, book.sha256);
        onProgress(100, "تم تجهيز الكتاب للقراءة");
      } catch (error) {
        throw asError(error, "تعذر تنزيل الكتاب");
      } finally {
        unlisten();
      }
      return;
    }
    if (!isNative()) throw new Error("تنزيل كتب الحديث متاح داخل التطبيق الأصلي فقط.");
    const listener = await HadithNative.addListener("downloadProgress", (event: NativeProgress) => {
      if (event.bookId === book.id) onProgress(event.percent, event.status);
    });
    try {
      await HadithNative.downloadBook({ bookId: book.id, url: book.downloadUrl, sha256: book.sha256 });
      onProgress(100, "تم تجهيز الكتاب للقراءة");
    } finally {
      await listener.remove();
    }
  },
  async deleteBook(bookId: string): Promise<void> {
    if (isDesktopHadithRuntime()) {
      await desktopHadith.deleteBook(bookId).catch(() => undefined);
      return;
    }
    if (isNative()) await HadithNative.deleteBook({ bookId });
  },
  async getChapters(bookId: string): Promise<HadithChapter[]> {
    return this.getChaptersForBook(bookId, "all");
  },
  async getBooks(bookId: string): Promise<HadithInnerBook[]> {
    if (isDesktopHadithRuntime()) {
      try {
        return (await desktopHadith.getBooks(bookId)).books;
      } catch (error) {
        throw asError(error, "تعذر قراءة كتب المصدر");
      }
    }
    if (!isNative()) return [];
    return (await HadithNative.getBooks({ bookId })).books;
  },
  async getChaptersForBook(bookId: string, innerBookId = "all"): Promise<HadithChapter[]> {
    if (isDesktopHadithRuntime()) {
      try {
        return (await desktopHadith.getChapters(bookId, innerBookId)).chapters;
      } catch (error) {
        throw asError(error, "تعذر قراءة أبواب الكتاب");
      }
    }
    if (!isNative()) return [];
    return (await HadithNative.getChapters({ bookId, innerBookId })).chapters;
  },
  async getHadiths(bookId: string, chapterId = "all", page = 1, search = "", innerBookId = "all"): Promise<{ total: number; totalPages: number; hadiths: HadithItem[] }> {
    if (isDesktopHadithRuntime()) {
      try {
        const data = await desktopHadith.getHadiths({ bookId, innerBookId, chapterId, page, limit: 20, search });
        return { total: data.total, totalPages: data.totalPages, hadiths: data.hadiths as unknown as HadithItem[] };
      } catch (error) {
        throw asError(error, "تعذر قراءة الأحاديث");
      }
    }
    if (!isNative()) throw new Error("قاعدة الحديث المحلية غير متاحة في هذه البيئة.");
    return HadithNative.getHadiths({ bookId, innerBookId, chapterId, page, limit: 20, search });
  },
  async searchOffline(query: string, bookId = "all"): Promise<HadithItem[]> {
    if (isDesktopHadithRuntime()) {
      try {
        return (await desktopHadith.searchHadiths({ query, bookId, limit: 40 })).results as unknown as HadithItem[];
      } catch (error) {
        throw asError(error, "تعذر البحث في الأحاديث");
      }
    }
    if (!isNative()) return [];
    return (await HadithNative.searchHadiths({ query, bookId, limit: 40 })).results;
  },
};
