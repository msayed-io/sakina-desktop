import React, { useState, useEffect, useMemo, useCallback, useRef, useLayoutEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import { createPortal } from "react-dom";
import {
  Library,
  BookOpen,
  Search,
  Bookmark,
  Share2,
  Copy,
  Sparkles,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Filter,
  Check,
  RotateCcw,
  BookMarked,
  Volume2,
  VolumeX,
  X,
  ArrowRight,
  List,
  AArrowUp,
  AArrowDown,
  Info,
  Award,
  BookText,
  BookmarkCheck,
  RefreshCw,
  AlertCircle,
  Flag,
  MessageSquare,
  ShieldCheck,
  Trash2,
  Wifi,
  WifiOff,
  Download,
} from "lucide-react";
import {
  HadithBookInfo,
  HadithInnerBook,
  HadithChapter,
  HadithItem,
  HadithBookmark,
  HadithListResponse,
} from "../types/hadith.types";
import { HadithNativeService } from "../services/HadithNativeService";
import SakeenahLineSpinner from "@/components/SakeenahLineSpinner";
import { createHadithShare } from "@/components/hadith-share/sheet";


interface HadithBooksScreenProps {
  isActive?: boolean;
  onBack?: () => void;
  onHideNavChange?: (hide: boolean) => void;
  onOpenSakinaLibrary?: () => void;
  onAskSakeenah?: (hadith: HadithItem) => void;
}

// Local Storage Keys
const BOOKMARKS_STORAGE_KEY = "sakeenah_hadith_bookmarks_v1";
const LAST_READ_STORAGE_KEY = "sakeenah_hadith_last_read_v1";
const REPORTS_STORAGE_KEY = "sakeenah_hadith_reports_v1";
const DISCLAIMER_STORAGE_KEY = "sakeenah_hadith_disclaimer_dismissed_v1";


const SAKINA_LIBRARY_GATE_IMAGE = "/images/sakina-library/sakina-library-gate.webp";

async function readHadithJson<T>(response: Response): Promise<T> {
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`تعذر تحميل بيانات الحديث (رمز ${response.status})`);
  }

  try {
    return JSON.parse(body) as T;
  } catch {
    throw new Error("استجابة بيانات الحديث غير صالحة");
  }
}

interface HadithReport {
  id: string;
  bookId: string;
  bookTitle: string;
  hadithnumber: number;
  chapterId?: string;
  chapterTitle: string;
  category: string;
  note: string;
  createdAt: number;
}

// Fallback static list of books for maximum client resilience
const FALLBACK_BOOKS: HadithBookInfo[] = [
  { id: "bukhari", titleArabic: "صحيح البخاري", authorArabic: "الإمام محمد بن إسماعيل البخاري", authorDeath: "256 هـ", hadithsCount: 7265, chaptersCount: 4048, description: "طبعة السلطانية / دار طوق النجاة؛ ترقيم محمد فؤاد عبد الباقي", category: "الكتب الستة", badgeColor: "bg-[#deab65]/20 dark:bg-[var(--sk-accent-bright)]/20 text-[var(--sk-on-accent)] border-[#deab65]/40 dark:border-[var(--sk-accent-bright)]/40", bgGradient: "from-[#deab65]/10 dark:from-[var(--sk-accent-bright)]/10 via-[#deab65]/5 dark:via-[var(--sk-accent-bright)]/5 to-transparent", editionSlug: "bukhari", downloadUrl: "https://github.com/msayed-io/sakina-hadith-data/releases/download/v1.0.0/sakina_bukhari.db", sha256: "e6ba85e8789e2bfb0c33a13e286cb022452c960228590eb8b6e359b7882bac8d", coverImage: "/images/hadith/author_bukhari.webp" },
  { id: "muslim", titleArabic: "صحيح مسلم", authorArabic: "الإمام مسلم بن الحجاج النيسابوري", authorDeath: "261 هـ", hadithsCount: 6347, chaptersCount: 1331, description: "تحقيق محمد فؤاد عبد الباقي؛ شامل المقدمة والأبواب", category: "الكتب الستة", badgeColor: "bg-[#deab65]/20 dark:bg-[var(--sk-accent-bright)]/20 text-[var(--sk-on-accent)] border-[#deab65]/40 dark:border-[var(--sk-accent-bright)]/40", bgGradient: "from-[#deab65]/10 dark:from-[var(--sk-accent-bright)]/10 via-[#deab65]/5 dark:via-[var(--sk-accent-bright)]/5 to-transparent", editionSlug: "muslim", downloadUrl: "https://github.com/msayed-io/sakina-hadith-data/releases/download/v1.0.0/sakina_muslim.db", sha256: "5c5f1de76eae09fc065d1f43b29666dac75860c8dcae06c92347ac7237df3de8", coverImage: "/images/hadith/author_muslim.webp" },
  { id: "abudawud", titleArabic: "سنن أبي داود", authorArabic: "الإمام أبو داود سليمان بن الأشعث السجستاني", authorDeath: "275 هـ", hadithsCount: 3657, chaptersCount: 1871, description: "تحقيق شعيب الأرنؤوط", category: "الكتب الستة", badgeColor: "bg-[#deab65]/20 dark:bg-[var(--sk-accent-bright)]/20 text-[var(--sk-on-accent)] border-[#deab65]/40 dark:border-[var(--sk-accent-bright)]/40", bgGradient: "from-[#deab65]/10 dark:from-[var(--sk-accent-bright)]/10 via-[#deab65]/5 dark:via-[var(--sk-accent-bright)]/5 to-transparent", editionSlug: "abudawud", downloadUrl: "https://github.com/msayed-io/sakina-hadith-data/releases/download/v1.0.0/sakina_abudawud.db", sha256: "221f50e4ef81845fa19296df85dab1b6506fef96a008c82a72e0c8baece47082", coverImage: "/images/hadith/author_abudawud.png" },
  { id: "tirmidhi", titleArabic: "جامع الترمذي", authorArabic: "الإمام أبو عيسى محمد بن عيسى الترمذي", authorDeath: "279 هـ", hadithsCount: 4325, chaptersCount: 2082, description: "تحقيق بشار عواد معروف", category: "الكتب الستة", badgeColor: "bg-[#deab65]/20 dark:bg-[var(--sk-accent-bright)]/20 text-[var(--sk-on-accent)] border-[#deab65]/40 dark:border-[var(--sk-accent-bright)]/40", bgGradient: "from-[#deab65]/10 dark:from-[var(--sk-accent-bright)]/10 via-[#deab65]/5 dark:via-[var(--sk-accent-bright)]/5 to-transparent", editionSlug: "tirmidhi", downloadUrl: "https://github.com/msayed-io/sakina-hadith-data/releases/download/v1.0.0/sakina_tirmidhi.db", sha256: "7b031b43310c77c09939a143b23582358831789abae7c9042bf1e238f65c4a06", coverImage: "/images/hadith/author_tirmidhi.png" },
  { id: "nasai", titleArabic: "سنن النسائي", authorArabic: "الإمام أحمد بن شعيب النسائي", authorDeath: "303 هـ", hadithsCount: 3674, chaptersCount: 2534, description: "طبعة الرسالة؛ اعتماد طبعة المحقق عبد الفتاح أبو غدة في المصدر", category: "الكتب الستة", badgeColor: "bg-[#deab65]/20 dark:bg-[var(--sk-accent-bright)]/20 text-[var(--sk-on-accent)] border-[#deab65]/40 dark:border-[var(--sk-accent-bright)]/40", bgGradient: "from-[#deab65]/10 dark:from-[var(--sk-accent-bright)]/10 via-[#deab65]/5 dark:via-[var(--sk-accent-bright)]/5 to-transparent", editionSlug: "nasai", downloadUrl: "https://github.com/msayed-io/sakina-hadith-data/releases/download/v1.0.0/sakina_nasai.db", sha256: "ec4001265a73b948ff90ce1d763269fbf93c7ca02ae505824cd1e0456263fa8d", coverImage: "/images/hadith/author_nasai.png" },
  { id: "ibnmajah", titleArabic: "سنن ابن ماجه", authorArabic: "الإمام أبو عبد الله محمد بن يزيد ابن ماجه", authorDeath: "273 هـ", hadithsCount: 4342, chaptersCount: 1480, description: "تحقيق محمد فؤاد عبد الباقي", category: "الكتب الستة", badgeColor: "bg-[#deab65]/20 dark:bg-[var(--sk-accent-bright)]/20 text-[var(--sk-on-accent)] border-[#deab65]/40 dark:border-[var(--sk-accent-bright)]/40", bgGradient: "from-[#deab65]/10 dark:from-[var(--sk-accent-bright)]/10 via-[#deab65]/5 dark:via-[var(--sk-accent-bright)]/5 to-transparent", editionSlug: "ibnmajah", downloadUrl: "https://github.com/msayed-io/sakina-hadith-data/releases/download/v1.0.0/sakina_ibnmajah.db", sha256: "e27ff2e88612ee4c7955ca0a6738f74a07725631b07ebeb638876240d4efd91f", coverImage: "/images/hadith/author_ibnmajah.png" },
  { id: "malik", titleArabic: "موطأ مالك", authorArabic: "الإمام مالك بن أنس الأصبحي", authorDeath: "179 هـ", hadithsCount: 1821, chaptersCount: 683, description: "رواية يحيى الليثي؛ تحقيق محمد فؤاد عبد الباقي", category: "الموطآت والمسانيد", badgeColor: "bg-[#deab65]/20 dark:bg-[var(--sk-accent-bright)]/20 text-[var(--sk-on-accent)] border-[#deab65]/40 dark:border-[var(--sk-accent-bright)]/40", bgGradient: "from-[#deab65]/10 dark:from-[var(--sk-accent-bright)]/10 via-[#deab65]/5 dark:via-[var(--sk-accent-bright)]/5 to-transparent", editionSlug: "malik", downloadUrl: "https://github.com/msayed-io/sakina-hadith-data/releases/download/v1.0.0/sakina_malik.db", sha256: "34bee79b54d750a781bb4df3fd2b3584101def986037ddf9d13e4862242b04bd", coverImage: "/images/hadith/author_malik.png" },
  { id: "ahmad", titleArabic: "مسند الإمام أحمد", authorArabic: "الإمام أحمد بن حنبل", authorDeath: "241 هـ", hadithsCount: 18000, chaptersCount: 1292, description: "طبعة الرسالة؛ تحقيق شعيب الأرنؤوط", category: "الموطآت والمسانيد", badgeColor: "bg-[#deab65]/20 dark:bg-[var(--sk-accent-bright)]/20 text-[var(--sk-on-accent)] border-[#deab65]/40 dark:border-[var(--sk-accent-bright)]/40", bgGradient: "from-[#deab65]/10 dark:from-[var(--sk-accent-bright)]/10 via-[#deab65]/5 dark:via-[var(--sk-accent-bright)]/5 to-transparent", editionSlug: "ahmad", downloadUrl: "https://github.com/msayed-io/sakina-hadith-data/releases/download/v1.0.0/sakina_ahmad.db", sha256: "a68ab1e8eba89dfe20a3d57b32c921f6f23f4626f610e4ffbff1220f25fd3336", coverImage: "/images/hadith/author_nawawi.png" },
  { id: "darimi", titleArabic: "سنن الدارمي", authorArabic: "الإمام عبد الله بن عبد الرحمن الدارمي", authorDeath: "255 هـ", hadithsCount: 3380, chaptersCount: 1317, description: "تحقيق حسين سليم أسد", category: "الموطآت والمسانيد", badgeColor: "bg-[#deab65]/20 dark:bg-[var(--sk-accent-bright)]/20 text-[var(--sk-on-accent)] border-[#deab65]/40 dark:border-[var(--sk-accent-bright)]/40", bgGradient: "from-[#deab65]/10 dark:from-[var(--sk-accent-bright)]/10 via-[#deab65]/5 dark:via-[var(--sk-accent-bright)]/5 to-transparent", editionSlug: "darimi", downloadUrl: "https://github.com/msayed-io/sakina-hadith-data/releases/download/v1.0.0/sakina_darimi.db", sha256: "e3360b63c7daddf8aee660a67a12814d2bdc00041e79999b08ce4ac06a6bfb35", coverImage: "/images/hadith/author_qudsiyyah.png" },
];
// Localize English Hadith grades to high-quality classical Arabic labels
export function localizeHadithGrade(grade: string | undefined): string | undefined {
  if (!grade) return undefined;
  const trimmed = grade.trim();
  const lower = trimmed.toLowerCase();

  if (lower === "sahih" || lower.includes("صحيح")) return "صحيح";
  if (lower === "hasan" || lower.includes("حسن")) return "حسن";
  if (lower === "daif" || lower.includes("da'if") || lower.includes("ضعيف")) return "ضعيف";
  if (lower === "maudu" || lower.includes("mowdu") || lower.includes("موضوع")) return "موضوع";
  if (lower === "mursal" || lower.includes("مرسل")) return "مرسل";
  if (lower === "shadh" || lower.includes("شاذ")) return "شاذ";
  if (lower === "munkar" || lower.includes("منكر")) return "منكر";

  return trimmed
    .replace(/\bSahih\b/gi, "صحيح")
    .replace(/\bHasan\b/gi, "حسن")
    .replace(/\bDaif\b/gi, "ضعيف")
    .replace(/\bDa'if\b/gi, "ضعيف")
    .replace(/\bMaudu\b/gi, "موضوع");
}

const HadithBooksScreen = React.memo(function HadithBooksScreen({ isActive = true, onBack, onHideNavChange, onOpenSakinaLibrary, onAskSakeenah }: HadithBooksScreenProps) {
  const shareRef = useRef<ReturnType<typeof createHadithShare> | null>(null);
  useLayoutEffect(() => {
    const share = createHadithShare();
    shareRef.current = share;
    return () => { shareRef.current = null; share.destroy(); };
  }, []);
  useEffect(() => { if (!isActive) shareRef.current?.close(); }, [isActive]);

  // State: Books metadata
  const [books, setBooks] = useState<HadithBookInfo[]>(FALLBACK_BOOKS);
  const [loadingBooks, setLoadingBooks] = useState(false);
  const [booksError, setBooksError] = useState<string | null>(null);

  // Active View Mode: 'library' | 'book_reader' | 'bookmarks' | 'search_global' | 'reports'
  const [viewMode, setViewMode] = useState<"library" | "book_reader" | "bookmarks" | "search_global" | "reports">("library");
  // ملكية التمرير (scroll-ownership-spec-ar.md) على مستوى هذه الشجرة الفرعية:
  // كل انتقال بين شاشات الحديث الفرعية يبدأ من الأعلى — والمالك هو المستند.
  const prevHadithSubRef = useRef(viewMode);
  useLayoutEffect(() => {
    if (prevHadithSubRef.current === viewMode) return;
    prevHadithSubRef.current = viewMode;
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [viewMode]);

  // Notify parent layout whether navigation bar should be hidden (when in any inner page)
  useEffect(() => {
    onHideNavChange?.(viewMode !== "library");
    return () => {
      onHideNavChange?.(false);
    };
  }, [viewMode, onHideNavChange]);

  // Selected Book & Reader State
  const [selectedBook, setSelectedBook] = useState<HadithBookInfo | null>(null);
  const [innerBooks, setInnerBooks] = useState<HadithInnerBook[]>([]);
  const [activeInnerBookId, setActiveInnerBookId] = useState<string>("all");
  const [chapters, setChapters] = useState<HadithChapter[]>([]);
  const [activeChapterId, setActiveChapterId] = useState<string>("all");
  const [loadingChapters, setLoadingChapters] = useState(false);
  const [showBookDrawer, setShowBookDrawer] = useState(false);
  const [showChapterDrawer, setShowChapterDrawer] = useState(false);
  const [bookSearchQuery, setBookSearchQuery] = useState("");
  const [chapterSearchQuery, setChapterSearchQuery] = useState("");
  const booksTriggerRef = useRef<HTMLButtonElement | null>(null);
  const booksMenuRef = useRef<HTMLDivElement | null>(null);
  const chaptersMenuRef = useRef<HTMLDivElement | null>(null);
  const bookRowsRef = useRef<Record<string, HTMLButtonElement | null>>({});
  const [menuPosition, setMenuPosition] = useState<{
    books: { top: number; left: number; width: number };
    chapters: { top: number; left: number; width: number };
  } | null>(null);

  // Hadiths Pagination & Filter State
  const [hadiths, setHadiths] = useState<HadithItem[]>([]);
  const [loadingHadiths, setLoadingHadiths] = useState(false);
  const [hadithsError, setHadithsError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalHadithsCount, setTotalHadithsCount] = useState(0);
  const [jumpHadithNum, setJumpHadithNum] = useState("");
  const [readerSearch, setReaderSearch] = useState("");

  // Search & Filter state for Library view
  const [libraryFilter, setLibraryFilter] = useState<string>("all");
  const [globalSearchQuery, setGlobalSearchQuery] = useState("");
  const [globalSearchResults, setGlobalSearchResults] = useState<HadithItem[]>([]);
  const [loadingGlobalSearch, setLoadingGlobalSearch] = useState(false);

  // Bookmarks & Last Read State
  const [bookmarks, setBookmarks] = useState<HadithBookmark[]>([]);
  const [lastRead, setLastRead] = useState<{
    bookId: string;
    bookTitle: string;
    hadithnumber: number;
    chapterTitle: string;
  } | null>(null);

  // Typo Reports State
  const [reports, setReports] = useState<HadithReport[]>([]);
  const [reportingHadith, setReportingHadith] = useState<HadithItem | null>(null);
  const [reportCategory, setReportCategory] = useState("خطأ في التشكيل أو الإعراب");
  const [reportNote, setReportNote] = useState("");
  const [reportSuccessToast, setReportSuccessToast] = useState(false);

  // Custom UI Options
  const [fontSize, setFontSize] = useState(20);
  const [speakingHadithNum, setSpeakingHadithNum] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showDisclaimer, setShowDisclaimer] = useState<boolean>(() => {
    try {
      const dismissed = localStorage.getItem(DISCLAIMER_STORAGE_KEY);
      return dismissed !== "true";
    } catch {
      return true;
    }
  });

  // ═══ إلغاء التنزيل ══════════════════════════════════════════════════════
  // البلجن الأصلي لا يوفّر cancel: الخيط يقرأ الدفق حتى النهاية. لذلك الإلغاء
  // على مستوى JS وحده: نُسجّل طلب الإلغاء لكل كتاب، ومع كل دفعة تقدم نتحقق
  // منه — فإن كان الكتاب قد أُلغي نتجاهل الرد النهائي ونمسح الملف الجزئي.
  // لا نمسّ منطق التنزيل ولا التحقق ولا التخزين، ولا نضيف أي شيء بصري.
  const cancelRequestedRef = useRef<Set<string>>(new Set());

  // Offline Indexing & Search Engine States
  const [downloadStats, setDownloadStats] = useState<Record<string, boolean>>({});
  const [isIndexing, setIsIndexing] = useState(false);
  const [downloadingBookId, setDownloadingBookId] = useState<string | null>(null);
  const [bookProgressMap, setBookProgressMap] = useState<Record<string, number>>({});
  const [indexingProgress, setIndexingProgress] = useState(0);
  const [indexingStatusText, setIndexingStatusText] = useState("");
  const [searchMethod, setSearchMethod] = useState<"offline">("offline");
  const [isSearchScopeDropdownOpen, setIsSearchScopeDropdownOpen] = useState(false);
  const [downloadSuccessAnim, setDownloadSuccessAnim] = useState(false);
  /** رسائل فشل التنزيل لكل كتاب — تُعرض داخل البطاقة لا في alert. */
  const [downloadErrorMap, setDownloadErrorMap] = useState<Record<string, string>>({});

  // Restore local user state once; refresh public book metadata only while active.
  useEffect(() => {
    loadBookmarksFromStorage();
    loadLastReadFromStorage();
    loadReportsFromStorage();
  }, []);

  // Check offline status for loaded books
  const checkOfflineStats = useCallback(async (currentBooks: HadithBookInfo[] = books) => {
    if (!currentBooks || currentBooks.length === 0) return;
    try {
      const stats = await HadithNativeService.getDownloadStats(currentBooks);
      setDownloadStats(stats);

      const hasAnyDownloaded = Object.values(stats).some(v => v === true);
      setSearchMethod("offline");
    } catch (err) {
      console.warn("Error checking offline search stats:", err);
    }
  }, [books]);

  useEffect(() => {
    if (!isActive) return;
    void checkOfflineStats(books);
  }, [isActive, books, checkOfflineStats]);

  // Handle toggling offline download/indexing for a single book
  const handleIndexBookToggle = async (book: HadithBookInfo) => {
    const isDownloaded = downloadStats[book.id];
    if (isDownloaded) {
      // Clear specific book
      await HadithNativeService.deleteBook(book.id);
      setDownloadStats(prev => ({ ...prev, [book.id]: false }));
      setBookProgressMap(prev => ({ ...prev, [book.id]: 0 }));
      const stats = await HadithNativeService.getDownloadStats(books);
      const hasAny = Object.values(stats).some(v => v === true);
      if (!hasAny) setSearchMethod("offline");
    } else {
      cancelRequestedRef.current.delete(book.id);
      setIsIndexing(true);
      setDownloadingBookId(book.id);
      setIndexingProgress(0);
      setBookProgressMap(prev => ({ ...prev, [book.id]: 0 }));
      setIndexingStatusText(`جاري تهيئة تحميل كتاب ${book.titleArabic}...`);
      setDownloadErrorMap(prev => {
        if (!prev[book.id]) return prev;
        const next = { ...prev };
        delete next[book.id];
        return next;
      });
      try {
        await HadithNativeService.downloadBook(book, (pct, status) => {
          setIndexingStatusText(status);
          setIndexingProgress(pct);
          setBookProgressMap(prev => ({ ...prev, [book.id]: pct }));
        });
        // أُلغي أثناء الجريان: لا نعتبره ناجحًا ولا نُعلن خطأً.
        if (cancelRequestedRef.current.has(book.id)) {
          cancelRequestedRef.current.delete(book.id);
          return;
        }
        setDownloadStats(prev => ({ ...prev, [book.id]: true }));
        setBookProgressMap(prev => ({ ...prev, [book.id]: 100 }));
        setSearchMethod("offline");
      } catch (err: any) {
        if (cancelRequestedRef.current.has(book.id)) {
          cancelRequestedRef.current.delete(book.id);
          return;
        }
        console.error("Error downloading book:", err);
        // رسالة داخل البطاقة بدل alert — نفس تصميم حالة الخطأ في المرجع.
        setDownloadErrorMap(prev => ({
          ...prev,
          [book.id]: err?.message || "تعذّر تجهيز الكتاب.",
        }));
      } finally {
        setIsIndexing(false);
        setDownloadingBookId(null);
        setIndexingProgress(0);
      }
    }
  };

  /** إيقاف التنزيل: علامة إلغاء + مسح الملف الجزئي. لا يمسّ أي منطق آخر. */
  const handleCancelDownload = (book: HadithBookInfo) => {
    cancelRequestedRef.current.add(book.id);
    setDownloadingBookId(null);
    setIsIndexing(false);
    setIndexingProgress(0);
    setBookProgressMap(prev => ({ ...prev, [book.id]: 0 }));
    void HadithNativeService.deleteBook(book.id).catch(() => undefined);
  };

  // Download and Index all Books to become Offline
  const handleIndexAllBooks = async () => {
    setIsIndexing(true);
    setIndexingProgress(0);
    try {
      const undownloaded = books.filter(b => !downloadStats[b.id]);
      if (undownloaded.length === 0) {
        setIndexingStatusText("تم تنزيل كتب الحديث المطلوبة بالفعل");
        setDownloadSuccessAnim(true);
        setTimeout(() => {
          setDownloadSuccessAnim(false);
          setIsIndexing(false);
        }, 1200);
        return;
      }

      let done = 0;
      for (const b of undownloaded) {
        setDownloadingBookId(b.id);
        setBookProgressMap(prev => ({ ...prev, [b.id]: 0 }));
        setIndexingStatusText(`جاري تحميل وفهرسة ${b.titleArabic}...`);
        await HadithNativeService.downloadBook(b, (pct, status) => {
          setIndexingStatusText(status);
          setBookProgressMap(prev => ({ ...prev, [b.id]: pct }));
          const eachWeight = 100 / undownloaded.length;
          const currentProgress = Math.floor((done * eachWeight) + (pct * eachWeight / 100));
          setIndexingProgress(currentProgress);
        });
        done++;
        setDownloadStats(prev => ({ ...prev, [b.id]: true }));
        setBookProgressMap(prev => ({ ...prev, [b.id]: 100 }));
      }

      setIndexingProgress(100);
      setIndexingStatusText("تم اكتمال تنزيل كتب الحديث");
      setSearchMethod("offline");
      setDownloadSuccessAnim(true);
      setTimeout(() => {
        setDownloadSuccessAnim(false);
        setIsIndexing(false);
        setIndexingProgress(0);
        setDownloadingBookId(null);
      }, 1500);
    } catch (err: any) {
      console.error("Indexing error:", err);
      setIndexingStatusText(`فشلت الفهرسة: ${err.message || err}`);
      setTimeout(() => {
        setIsIndexing(false);
        setDownloadingBookId(null);
      }, 3000);
    }
  };


  const loadBookmarksFromStorage = () => {
    try {
      const saved = localStorage.getItem(BOOKMARKS_STORAGE_KEY);
      if (saved) {
        setBookmarks(JSON.parse(saved));
      }
    } catch (e) {
      console.warn("Could not load bookmarks:", e);
    }
  };

  const loadLastReadFromStorage = () => {
    try {
      const saved = localStorage.getItem(LAST_READ_STORAGE_KEY);
      if (saved) {
        setLastRead(JSON.parse(saved));
      }
    } catch (e) {
      console.warn("Could not load last read:", e);
    }
  };

  /** يحافظ على البلاغات المحفوظة دون إعادة تفسير عناوين الأبواب. */
  const migrateReport = (r: HadithReport): HadithReport => r;

  const loadReportsFromStorage = () => {
    try {
      const saved = localStorage.getItem(REPORTS_STORAGE_KEY);
      if (saved) {
        // ترحيل وقت العرض: البلاغات المحفوظة قبل إصلاح الأسماء تحمل «كتاب رقم N».
        // نستبدلها بالاسم الأصلي من رقم الباب داخل كتابه، بلا لمس أي بيان آخر.
        setReports((JSON.parse(saved) as HadithReport[]).map(migrateReport));
      }
    } catch (e) {
      console.warn("Could not load reports:", e);
    }
  };

  const saveBookmarkToggle = (hadith: HadithItem) => {
    const id = `${hadith.bookId}_${hadith.hadithnumber}`;
    const exists = bookmarks.some((b) => b.id === id);

    let updated: HadithBookmark[];
    if (exists) {
      updated = bookmarks.filter((b) => b.id !== id);
    } else {
      const newItem: HadithBookmark = {
        id,
        bookId: hadith.bookId,
        bookTitle: hadith.bookTitle,
        hadithnumber: hadith.hadithnumber,
        chapterTitle: hadith.chapterTitle,
        textSnippet: hadith.text.slice(0, 120) + "...",
        savedAt: Date.now(),
      };
      updated = [newItem, ...bookmarks];
    }
    setBookmarks(updated);
    try {
      localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(updated));
    } catch (e) {
      console.warn("Error saving bookmarks:", e);
    }
  };

  const isBookmarked = (hadith: HadithItem) => {
    return bookmarks.some((b) => b.id === `${hadith.bookId}_${hadith.hadithnumber}`);
  };

  const updateLastRead = (hadith: HadithItem) => {
    const lr = {
      bookId: hadith.bookId,
      bookTitle: hadith.bookTitle,
      hadithnumber: hadith.hadithnumber,
      chapterTitle: hadith.chapterTitle,
    };
    setLastRead(lr);
    try {
      localStorage.setItem(LAST_READ_STORAGE_KEY, JSON.stringify(lr));
    } catch (e) {
      console.warn("Error saving last read:", e);
    }
  };

  // Submit Typo Report
  const handleSubmitReport = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportingHadith || !reportNote.trim()) return;

    const newReport: HadithReport = {
      id: `report_${Date.now()}`,
      bookId: reportingHadith.bookId,
      bookTitle: reportingHadith.bookTitle,
      hadithnumber: reportingHadith.hadithnumber,
      chapterId: reportingHadith.chapterId,
      chapterTitle: reportingHadith.chapterTitle,
      category: reportCategory,
      note: reportNote.trim(),
      createdAt: Date.now(),
    };

    const updated = [newReport, ...reports];
    setReports(updated);
    try {
      localStorage.setItem(REPORTS_STORAGE_KEY, JSON.stringify(updated));
    } catch (err) {
      console.warn("Error saving report:", err);
    }

    setReportingHadith(null);
    setReportNote("");
    setReportSuccessToast(true);
    setTimeout(() => setReportSuccessToast(false), 2000);
  };

  const handleDeleteReport = (id: string) => {
    const updated = reports.filter((r) => r.id !== id);
    setReports(updated);
    try {
      localStorage.setItem(REPORTS_STORAGE_KEY, JSON.stringify(updated));
    } catch (err) {
      console.warn("Error deleting report:", err);
    }
  };

  // Open a specific Book from the verified local SQLite database.
  const handleOpenBook = async (book: HadithBookInfo, chapterIdToOpen: string = "all", initialPage: number = 1) => {
    setSelectedBook(book);
    setActiveInnerBookId("all");
    setActiveChapterId(chapterIdToOpen);
    setPage(initialPage);
    setReaderSearch("");
    setViewMode("book_reader");
    setHadiths([]);
    setInnerBooks([]);
    setShowBookDrawer(false);
    setShowChapterDrawer(false);
    setLoadingChapters(true);
    try {
      const localBooks = await HadithNativeService.getBooks(book.id);
      setInnerBooks(localBooks);
      const localChapters = await HadithNativeService.getChaptersForBook(book.id, "all");
      setChapters(localChapters);
      await fetchHadiths(book.id, chapterIdToOpen, initialPage, "", "all");
    } catch (error: any) {
      setHadithsError(error?.message || "قم بتنزيل الكتاب أولًا لفتحه");
    } finally {
      setLoadingChapters(false);
    }
  };
  const fetchHadiths = useCallback(
    async (bookId: string, chapterId: string, p: number, search: string, innerBookId = activeInnerBookId) => {
      setLoadingHadiths(true);
      setHadithsError(null);
      try {
        const data = await HadithNativeService.getHadiths(bookId, chapterId, p, search, innerBookId);
        setHadiths(data.hadiths);
        setTotalPages(data.totalPages);
        setTotalHadithsCount(data.total);
        window.scrollTo({ top: 0, behavior: "smooth" });
      } catch (error: any) {
        setHadithsError(error?.message || "حدث خطأ أثناء قراءة قاعدة الحديث المحلية");
      } finally {
        setLoadingHadiths(false);
      }
    }, [activeInnerBookId]
  );
  const handleInnerBookSelect = async (innerBookId: string) => {
    if (!selectedBook) return;
    setActiveInnerBookId(innerBookId);
    setActiveChapterId("all");
    setPage(1);
    setShowBookDrawer(true);
    setShowChapterDrawer(true);
    setLoadingChapters(true);
    try {
      const localChapters = await HadithNativeService.getChaptersForBook(selectedBook.id, innerBookId);
      setChapters(localChapters);
      await fetchHadiths(selectedBook.id, "all", 1, "", innerBookId);
    } catch (error: any) {
      setHadithsError(error?.message || "تعذر تحميل أبواب الكتاب");
    } finally {
      setLoadingChapters(false);
    }
  };
  const handleChapterSelect = (chId: string) => {
    setActiveChapterId(chId);
    setPage(1);
    setShowChapterDrawer(false);
    if (selectedBook) {
      fetchHadiths(selectedBook.id, chId, 1, readerSearch, activeInnerBookId);
    }
  };

  useLayoutEffect(() => {
    if (!showBookDrawer && !showChapterDrawer) {
      setMenuPosition(null);
      return;
    }

    const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));
    const updateMenuPosition = () => {
      const trigger = booksTriggerRef.current;
      if (!trigger) return;

      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const edge = 12;
      const gap = 4;
      const triggerRect = trigger.getBoundingClientRect();
      const bothMenusOpen = showBookDrawer && showChapterDrawer;
      const pairWidth = bothMenusOpen ? Math.max(0, Math.floor((viewportWidth - (edge * 2) - gap) / 2)) : Math.min(300, viewportWidth - (edge * 2));
      const booksWidth = pairWidth;
      const chaptersWidth = pairWidth;
      const booksHeight = booksMenuRef.current?.getBoundingClientRect().height || 380;
      const chaptersHeight = chaptersMenuRef.current?.getBoundingClientRect().height || 380;
      const selectedRow = bookRowsRef.current[activeInnerBookId] || bookRowsRef.current.all;

      const fitVertical = (anchorTop: number, anchorBottom: number, height: number) => {
        let top = anchorTop;
        if (top + height > viewportHeight - edge) top = anchorBottom - height;
        return clamp(top, edge, viewportHeight - edge - height);
      };

      let booksLeft: number;
      let chaptersLeft: number;
      if (bothMenusOpen) {
        const groupWidth = booksWidth + gap + chaptersWidth;
        const groupLeft = clamp(triggerRect.right - groupWidth, edge, viewportWidth - edge - groupWidth);
        chaptersLeft = groupLeft;
        booksLeft = groupLeft + chaptersWidth + gap;
      } else {
        booksLeft = clamp(triggerRect.right - booksWidth, edge, viewportWidth - edge - booksWidth);
        chaptersLeft = clamp(booksLeft - gap - chaptersWidth, edge, viewportWidth - edge - chaptersWidth);
      }

      const booksTop = fitVertical(triggerRect.bottom + 8, triggerRect.top - 8, booksHeight);
      const rowRect = selectedRow?.getBoundingClientRect();
      const chaptersAnchorTop = rowRect?.top ?? triggerRect.bottom + 8;
      const chaptersAnchorBottom = rowRect?.bottom ?? triggerRect.top - 8;
      const chaptersTop = fitVertical(chaptersAnchorTop, chaptersAnchorBottom, chaptersHeight);

      setMenuPosition({
        books: { top: booksTop, left: booksLeft, width: booksWidth },
        chapters: { top: chaptersTop, left: chaptersLeft, width: chaptersWidth },
      });
    };

    const frame = window.requestAnimationFrame(updateMenuPosition);
    window.addEventListener("resize", updateMenuPosition);
    window.addEventListener("scroll", updateMenuPosition, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updateMenuPosition);
      window.removeEventListener("scroll", updateMenuPosition, true);
    };
  }, [showBookDrawer, showChapterDrawer, activeInnerBookId, innerBooks.length, chapters.length, loadingChapters, bookSearchQuery, chapterSearchQuery]);

  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > totalPages) return;
    setPage(newPage);
    if (selectedBook) {
      fetchHadiths(selectedBook.id, activeChapterId, newPage, readerSearch, activeInnerBookId);
    }
  };

  const handleReaderSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    if (selectedBook) {
      fetchHadiths(selectedBook.id, activeChapterId, 1, readerSearch, activeInnerBookId);
    }
  };

  const handleJumpToHadith = (e: React.FormEvent) => {
    e.preventDefault();
    if (!jumpHadithNum || !selectedBook) return;
    setReaderSearch(jumpHadithNum.trim());
    setActiveChapterId("all");
    setPage(1);
    fetchHadiths(selectedBook.id, "all", 1, jumpHadithNum.trim(), activeInnerBookId);
  };

  // البحث العام داخل قواعد SQLite المحملة.
  const handleGlobalSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!globalSearchQuery.trim()) return;

    setViewMode("search_global");
    setLoadingGlobalSearch(true);
    setGlobalSearchResults([]);

    try {
      const results = await HadithNativeService.searchOffline(globalSearchQuery.trim(), "all");
      setGlobalSearchResults(results);
    } catch (error) {
      console.error("Hadith native search failed:", error);
    } finally {
      setLoadingGlobalSearch(false);
    }
  };

  // Copy Hadith Text
  const handleCopyHadith = (hadith: HadithItem) => {
    const textToCopy = `[${hadith.bookTitle} - حديث رقم ${hadith.hadithnumber}]\n${hadith.chapterTitle}\n\n${hadith.text}\n\nتطبيق سكينة - الموسوعة الحديثية`;
    navigator.clipboard.writeText(textToCopy);
    setCopiedId(`${hadith.bookId}_${hadith.hadithnumber}`);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Open immediately with the currently rendered in-memory record; no fetch.
  const handleShareHadith = (hadith: HadithItem) => {
    shareRef.current?.open({
      source: hadith.bookTitle,
      book: hadith.chapterTitle,
      chapter: undefined,
      number: hadith.hadithnumber,
      grade: localizeHadithGrade(hadith.grade),
      text: hadith.text,
    });
  };

  // Speech Audio
  const handleSpeechHadith = (hadith: HadithItem) => {
    if ("speechSynthesis" in window) {
      if (speakingHadithNum === hadith.hadithnumber) {
        window.speechSynthesis.cancel();
        setSpeakingHadithNum(null);
        return;
      }

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(hadith.text);
      utterance.lang = "ar-SA";
      utterance.rate = 0.9;

      utterance.onend = () => setSpeakingHadithNum(null);
      utterance.onerror = () => setSpeakingHadithNum(null);

      setSpeakingHadithNum(hadith.hadithnumber);
      window.speechSynthesis.speak(utterance);
    } else {
      alert("خاصية القراءة الصوتية غير مدعومة في متصفحك الحالي.");
    }
  };

  // Filtered books list
  const filteredBooks = useMemo(() => {
    if (libraryFilter === "all") return books;
    return books.filter((b) => b.category === libraryFilter);
  }, [books, libraryFilter]);

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[var(--sk-bg)] text-[var(--sk-label)] font-sans pb-28 relative flex flex-col"
    >
      {/* ── Toast Notification for Typo Report ── */}
      <AnimatePresence>
        {reportSuccessToast && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            role="status"
            className="app-toast app-toast--success"
          >
            <span className="app-toast__icon" aria-hidden="true">✓</span>
            <span>تم تدوين وحفظ ملاحظتك وتصحيحك بنجاح في سجل بلاغاتك المحلية!</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── FLOATING TOP HEADER (FIXED VIEWPORT CAPSULES) ── */}
      <div className="desktop-capsule-rail z-40">
        {/* Right Side (RTL): Return Button (if in subview) & Title Capsule */}
        <div className="flex items-center gap-2 pointer-events-auto">
          {/* Return button if inside a book or subview */}
          {viewMode !== "library" && (
            <button
              onClick={() => setViewMode("library")}
              className="w-10 h-10 cut-crystal-capsule sk-rim flex items-center justify-center text-[var(--sk-label)] active:scale-95 transition-all cursor-pointer shadow-2xs shrink-0"
              title="العودة للمكتبة"
              aria-label="العودة"
            >
              <ChevronRight className="w-5 h-5 text-[var(--sk-label)]" />
            </button>
          )}

          {/* Title Capsule */}
          <div className="px-4 h-10 cut-crystal-capsule sk-rim flex items-center justify-center text-[var(--sk-label)] shadow-2xs">
            <span className="text-[13.5px] font-bold whitespace-nowrap">
              {viewMode === "book_reader" && selectedBook
                ? selectedBook.titleArabic
                : viewMode === "bookmarks"
                ? "الأحاديث المحفوظة"
                : viewMode === "reports"
                ? "ملاحظاتي وبلاغاتي"
                : viewMode === "search_global"
                ? "نتائج البحث الشامل"
                : "الكتب"}
            </span>
          </div>
        </div>

        {/* Left Side (RTL): Grouped Combined Capsule for Bookmarks & Notes */}
        <div className="flex items-center gap-2 pointer-events-auto">
          <div className="h-10 p-1 cut-crystal-capsule sk-rim flex items-center gap-1 shadow-2xs">
            {/* Bookmarks Section */}
            <button
              onClick={() => setViewMode(viewMode === "bookmarks" ? "library" : "bookmarks")}
              className={`h-8 px-3 rounded-[20px] flex items-center gap-1.5 text-xs font-bold transition-all cursor-pointer ${
                viewMode === "bookmarks"
                  ? "bg-[var(--sk-espresso-fill)] text-[var(--sk-on-espresso)] shadow-xs"
                  : "text-[var(--sk-label)] hover:bg-[#2b1a10]/5 dark:hover:bg-[var(--sk-shade)]/5"
              }`}
              title="المحفوظات"
            >
              <BookmarkCheck className={`w-3.5 h-3.5 ${viewMode === "bookmarks" ? "text-[var(--sk-on-espresso)]" : "text-[var(--sk-accent-deep)]"}`} />
              <span className="hidden sm:inline">المحفوظات</span>
              {bookmarks.length > 0 && (
                <span className={`px-1.5 py-0.5 text-[10px] font-black rounded-full leading-none flex items-center justify-center min-w-[16px] sk-rim ${
                  viewMode === "bookmarks"
                    ? "bg-[var(--sk-accent-bright)] text-[var(--sk-on-espresso)]"
                    : "bg-[var(--sk-espresso-fill)] text-[var(--sk-on-espresso)]"
                }`}>
                  {bookmarks.length}
                </span>
              )}
            </button>

            {/* Notes / Reports Section */}
            <button
              onClick={() => setViewMode(viewMode === "reports" ? "library" : "reports")}
              className={`h-8 px-3 rounded-[20px] flex items-center gap-1.5 text-xs font-bold transition-all cursor-pointer ${
                viewMode === "reports"
                  ? "bg-[var(--sk-espresso-fill)] text-[var(--sk-on-espresso)] shadow-xs"
                  : "text-[var(--sk-label)] hover:bg-[#2b1a10]/5 dark:hover:bg-[var(--sk-shade)]/5"
              }`}
              title="ملاحظاتي وبلاغاتي"
            >
              <Flag className={`w-3.5 h-3.5 ${viewMode === "reports" ? "text-[var(--sk-on-espresso)]" : "text-[var(--sk-accent-deep)]"}`} />
              <span className="hidden sm:inline">ملاحظاتي</span>
              {reports.length > 0 && (
                <span className={`px-1.5 py-0.5 text-[10px] font-black rounded-full leading-none flex items-center justify-center min-w-[16px] sk-rim ${
                  viewMode === "reports"
                    ? "bg-[var(--sk-accent-bright)] text-[var(--sk-on-espresso)]"
                    : "bg-[var(--sk-espresso-fill)] text-[var(--sk-on-espresso)]"
                }`}>
                  {reports.length}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* ── SCROLLABLE BODY ── */}
      <div className="flex-1 max-w-5xl w-full mx-auto px-4 pt-20 sm:pt-24 pb-24">

        {/* ── 1. SCHOLARLY DISCLAIMER NOTICE (تنويه الموثوقية العلمي) ── */}
        {showDisclaimer && (
          <motion.div
            initial={{ opacity: 0, y: -5 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-4 p-4 cut-crystal-satin border border-amber-900/10 rounded-[22px] flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-xs"
          >
            <div className="flex items-start gap-2.5">
              <div className="p-2 rounded-xl bg-[#deab65]/15 dark:bg-[var(--sk-accent-bright)]/15 text-[var(--sk-accent-deep)] shrink-0 mt-0.5 md:mt-0">
                <Info className="w-4 h-4" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-[var(--sk-label)] text-sm">تنويه موثوقية وإخلاء مسؤولية علمي:</span>
                  <span className="px-2.5 py-1 rounded-full bg-[#deab65]/20 dark:bg-[var(--sk-accent-bright)]/20 text-[var(--sk-accent-deep)] font-black text-[11px] border border-[#deab65]/30 dark:border-[var(--sk-accent-bright)]/30">
                    الترقيم الدولي / طبعة دار السلام
                  </span>
                </div>
                <p className="text-[var(--sk-espresso2)] leading-relaxed">
                  هذه الموسوعة الرقمية مخصصة للاستئناس والمدارسة والمطالعة الميسرة. نظراً لطبيعة السحب البرمجي واختلاف طبعات الترقيم الحديثية، يُنصح الطلاب والباحثون بالرجوع للنسخ المطبوعة المحققة المعتمدة في الاستدلالات الدقيقة والمسائل الفقهية.
                </p>
              </div>
            </div>

            <button
              onClick={() => {
                setShowDisclaimer(false);
                try {
                  localStorage.setItem(DISCLAIMER_STORAGE_KEY, "true");
                } catch (e) {
                  console.error("Error saving disclaimer preference:", e);
                }
              }}
              className="px-3.5 py-1.5 cut-crystal-capsule text-xs font-bold text-[var(--sk-label2)] hover:text-[var(--sk-label)] shrink-0 self-end md:self-center cursor-pointer"
            >
              فهمت ذلك
            </button>
          </motion.div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            VIEW 1: LIBRARY MAIN VIEW (قائمة الكتب الستة)
            ════════════════════════════════════════════════════════════════ */}
        {viewMode === "library" && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-5"
          >
            {/* Last Read Banner (if exists) */}
            {lastRead && (
              <div className="p-5 cut-crystal-panel rounded-[26px] border border-[#deab65]/30 dark:border-[var(--sk-accent-bright)]/30 relative overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1 z-10">
                  <div className="flex items-center gap-2 text-[var(--sk-accent-bright)] text-xs font-extrabold">
                    <BookMarked className="w-4 h-4" />
                    <span>مواصلة القراءة السابقة</span>
                  </div>
                  <h3 className="text-base font-bold text-[var(--sk-label)]">
                    {lastRead.bookTitle} - <span className="text-[var(--sk-accent-bright)]">حديث رقم [{lastRead.hadithnumber}]</span>
                  </h3>
                  <p className="text-xs text-[var(--sk-espresso2)] line-clamp-1">{lastRead.chapterTitle}</p>
                </div>

                <button
                  onClick={() => {
                    const bk = books.find((b) => b.id === lastRead.bookId);
                    if (bk) {
                      handleOpenBook(bk, "all", 1);
                      setReaderSearch(lastRead.hadithnumber.toString());
                    }
                  }}
                  className="z-10 px-4 py-2.5 cut-crystal-capsule-gold text-xs font-extrabold transition flex items-center justify-center gap-1.5 shadow-sm self-start sm:self-center cursor-pointer"
                >
                  <span>متابعة من هنا</span>
                  <ChevronLeft className="w-4 h-4 text-[var(--sk-label)]" />
                </button>

                <Library className="absolute -left-4 -bottom-4 w-32 h-32 text-[#2b1a10]/5 dark:text-[var(--sk-label)]/5 pointer-events-none" />
              </div>
            )}

            {onOpenSakinaLibrary && (
              <motion.button
                type="button"
                onClick={onOpenSakinaLibrary}
                whileTap={{ scale: 0.985 }}
                className="group relative isolate flex min-h-[142px] w-full items-end justify-between gap-4 overflow-hidden rounded-[28px] border border-[#fdfcfb]/20 dark:border-[#fdfcfb]/20 bg-[var(--sk-espresso-fill)] p-4 text-right text-[var(--sk-on-espresso)] shadow-[var(--glass-ambient)] transition-transform active:scale-[0.99] sm:min-h-[156px] sm:p-5"
                style={{
                  backgroundImage: `linear-gradient(270deg, rgba(43,26,16,0.9) 0%, rgba(43,26,16,0.62) 54%, rgba(43,26,16,0.2) 100%), url(${SAKINA_LIBRARY_GATE_IMAGE})`,
                  backgroundPosition: "center",
                  backgroundSize: "cover",
                }}
              >
                <div className="relative z-10 min-w-0 max-w-[84%] rounded-[22px] border border-[#f7dfb4]/15 dark:border-[var(--sk-champagne)]/15 bg-[#2b1a10]/28 dark:bg-[var(--sk-shade)]/28 p-3 backdrop-blur-[2px] sm:p-3.5">
                  <div className="mb-1.5 flex items-center gap-2 text-[10px] font-black text-[var(--sk-champagne)]">
                    <span>مكتبة سكينة</span>
                    <span className="rounded-full border border-[#f7dfb4]/20 dark:border-[var(--sk-champagne)]/20 bg-[#2b1a10]/25 dark:bg-[var(--sk-shade)]/25 px-2 py-1 text-[9px]">قسم جديد</span>
                  </div>
                  <h2 className="truncate text-[15px] font-black text-[var(--sk-bg3)] dark:text-[#fdfcfb] sm:text-base">الدروس والمحاضرات</h2>
                  <p className="mt-1 line-clamp-2 text-[11px] font-bold leading-5 text-[#fdfcfb]/78 dark:text-[#fdfcfb]/78">دروس مرتبة من الشيخ إلى السلسلة ثم الدرس، من مصادر يتم اعتمادها ومراجعتها.</p>
                </div>
                <ChevronLeft className="relative z-10 mb-1 h-5 w-5 shrink-0 text-[var(--sk-champagne)] transition-transform duration-200 group-hover:-translate-x-0.5" />
              </motion.button>
            )}

            {/* Global Search Bar with Integrated Scope Dropdown Toggle */}
            <form onSubmit={handleGlobalSearchSubmit} className="relative z-[15]">
              <div className="cut-crystal-input sk-rim flex items-center px-4 py-2">
                <Search className="w-5 h-5 text-[var(--sk-accent-bright)] shrink-0 ml-3" />
                <input
                  type="text"
                  value={globalSearchQuery}
                  onChange={(e) => setGlobalSearchQuery(e.target.value)}
                  placeholder="ابحث بالنص أو الكلمة أو رقم الحديث في جميع الكتب النبوية..."
                  className="w-full bg-transparent border-none text-sm text-[var(--sk-label)] placeholder-[#7f6a55]/60 dark:placeholder-[var(--sk-label2)]/60 focus:outline-none py-1 font-sans"
                />

                {/* Search Button Capsule with Separated Arrow Button */}
                <div className="flex items-center gap-[1px] shrink-0 mr-2 cut-crystal-capsule-gold overflow-hidden p-0.5 rounded-full shadow-xs">
                  {/* Primary Action Button: Execute Global Search */}
                  <button
                    type="submit"
                    className="px-3 py-1 text-xs font-black text-[var(--sk-label)] hover:bg-black/5 transition cursor-pointer flex items-center gap-1 rounded-r-full"
                  >
                    <span>بحث شامل</span>
                  </button>

                  {/* Divider */}
                  <div className="w-[1px] h-4 bg-[#2b1a10]/20 dark:bg-[var(--sk-shade)]/20 my-auto" />

                  {/* Secondary Action Button: Toggle Search Scope Dropdown */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                      setIsSearchScopeDropdownOpen(!isSearchScopeDropdownOpen);
                    }}
                    className="px-2 py-1 text-xs font-black text-[var(--sk-label)] hover:bg-black/5 transition cursor-pointer flex items-center justify-center rounded-l-full"
                    title="خيارات ونطاق البحث"
                    aria-label="خيارات ونطاق البحث"
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-[var(--sk-label)] transition-transform duration-300 ${
                        isSearchScopeDropdownOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Glassmorphism Dropdown Menu */}
              <AnimatePresence>
                {isSearchScopeDropdownOpen && (
                  <>
                    {/* Backdrop Overlay for closing when clicking outside */}
                    <div
                      className="fixed inset-0 z-30 cursor-default"
                      onClick={() => setIsSearchScopeDropdownOpen(false)}
                    />

                    <motion.div
                      initial={{ opacity: 0, y: -6, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.96 }}
                      transition={{ duration: 0.12, ease: "easeOut" }}
                      className="absolute left-0 mt-2 w-56 max-h-[320px] overflow-y-auto cut-crystal-panel rounded-[20px] shadow-2xl z-40 p-3 space-y-2.5 hide-scrollbar"
                      style={{ position: "absolute" }}
                    >
                      {/* Dropdown Top Header */}
                      <div className="flex items-center justify-between pb-2 border-b border-[#e6dccf]/60 dark:border-[var(--sk-sep)]/60 px-0.5">
                        <span className="text-[11.5px] font-black text-[var(--sk-label)]">
                          محرك البحث
                        </span>

                        {/* Settings-styled Switch for Offline / Online Mode */}
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-bold text-[var(--sk-label2)]">
                            {searchMethod === "offline" ? "محلي" : "محلي"}
                          </span>
                          <button
                            type="button"
                            onClick={() => setSearchMethod("offline")}
                            className="relative w-9 h-5 rounded-full p-0.5 transition-colors duration-300 focus:outline-none flex items-center shadow-inner cursor-pointer"
                            style={{
                              backgroundColor: searchMethod === "offline" ? "var(--sk-accent)" : "var(--sk-sep)",
                              justifyContent: searchMethod === "offline" ? "flex-start" : "flex-end",
                            }}
                            title="البحث داخل الكتب المحملة"
                          >
                            <motion.div
                              layout
                              transition={{ type: "spring", stiffness: 500, damping: 28 }}
                              data-checked={searchMethod === "offline"}
                              className="w-4 h-4 rounded-full bg-white shadow-md border border-white dark:data-[checked=true]:bg-black dark:data-[checked=true]:border-black flex items-center justify-center shrink-0"
                            >
                              {searchMethod === "offline" ? (
                                <WifiOff className="w-2.5 h-2.5 text-[var(--sk-accent)]" />
                              ) : (
                                <Wifi className="w-2.5 h-2.5 text-[var(--sk-label2)]" />
                              )}
                            </motion.div>
                          </button>
                        </div>
                      </div>

                      {/* Dropdown Body Content */}
                      {searchMethod === "offline" ? (
                        <>
                          {isIndexing ? (
                            /* Real Downloading & Progress State */
                            <div className="py-2.5 px-1 space-y-2.5">
                              <div className="flex items-center justify-between text-xs font-bold text-[var(--sk-label2)]">
                                <span className="text-[var(--sk-label)] text-[11.5px] font-extrabold flex items-center gap-1.5">
                                  <SakeenahLineSpinner size={32} color="var(--sk-accent-bright)" label="جارٍ تحميل الكتاب" className="shrink-0" />
                                  جاري التحميل...
                                </span>
                                <span className="text-[var(--sk-accent-bright)] font-black text-[12px]">{indexingProgress}%</span>
                              </div>

                              {/* Rounded Progress Bar */}
                              <div className="w-full h-2 bg-[#2b1a10]/10 dark:bg-[var(--sk-shade)]/10 rounded-full overflow-hidden p-[1px] border border-[var(--sk-sep)]">
                                <div
                                  className="h-full bg-gradient-to-r from-[var(--sk-accent-bright)] to-[var(--sk-accent-deep)] rounded-full transition-all duration-300"
                                  style={{ width: `${indexingProgress}%` }}
                                />
                              </div>

                              <p className="text-[10.5px] text-[var(--sk-label2)] font-bold text-center truncate">
                                {indexingStatusText}
                              </p>
                            </div>
                          ) : downloadSuccessAnim ? (
                            /* Success Animation Checkmark */
                            <motion.div
                              initial={{ scale: 0.7, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              exit={{ scale: 0.7, opacity: 0 }}
                              transition={{ type: "spring", damping: 15, stiffness: 300 }}
                              className="py-5 flex flex-col items-center justify-center space-y-2"
                            >
                              <div className="w-10 h-10 rounded-full bg-[#deab65]/20 dark:bg-[var(--sk-accent-bright)]/20 text-[var(--sk-accent-deep)] flex items-center justify-center border border-[#deab65]/40 dark:border-[var(--sk-accent-bright)]/40 shadow-sm">
                                <Check className="w-5 h-5 stroke-[3]" />
                              </div>
                              <span className="text-xs font-black text-[var(--sk-label)]">تم اكتمال التنزيل بنجاح!</span>
                            </motion.div>
                          ) : !Object.values(downloadStats).some((v) => v === true) ? (
                            /* Un-downloaded Prompt & Button */
                            <div className="py-2 space-y-3 text-center">
                              <p className="text-[11.5px] text-[var(--sk-espresso2)] font-bold leading-relaxed">
                                اضغط للتنزيل للبحث بدون إنترنت
                              </p>
                              <button
                                type="button"
                                onClick={handleIndexAllBooks}
                                className="w-full py-2 px-4 cut-crystal-capsule-gold text-xs font-black flex items-center justify-center gap-2 shadow-sm transition active:scale-[0.98] cursor-pointer"
                              >
                                <Download className="w-4 h-4 text-[var(--sk-label)]" />
                                <span>تنزيل الآن</span>
                              </button>
                            </div>
                          ) : (
                            /* Downloaded Books Checklist / Actions */
                            <div className="space-y-2">
                              <div className="flex items-center justify-between text-[11px] font-extrabold text-[var(--sk-label2)] pb-1">
                                <span>حالة كتب الحديث المحملة:</span>
                                {books.some((b) => !downloadStats[b.id]) && (
                                  <button
                                    type="button"
                                    onClick={handleIndexAllBooks}
                                    className="text-[10px] text-[var(--sk-accent-bright)] hover:underline font-bold cursor-pointer"
                                  >
                                    تنزيل الكل
                                  </button>
                                )}
                              </div>
                              <div className="space-y-1.5 max-h-[180px] overflow-y-auto pr-0.5">
                                {books.map((b) => {
                                  const isDownloaded = downloadStats[b.id];
                                  return (
                                    <div
                                      key={b.id}
                                      className="p-2 rounded-xl bg-[#f7f2ea]/80 dark:bg-[var(--sk-bg2)]/80 border border-[#e6dccf]/80 dark:border-[var(--sk-sep)]/80 flex items-center justify-between text-xs"
                                    >
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        {isDownloaded ? (
                                          <Check className="w-3.5 h-3.5 text-[var(--sk-accent-bright)] shrink-0" />
                                        ) : (
                                          <div className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                                        )}
                                        <span className="font-bold text-[var(--sk-label)] text-[11.5px] truncate">
                                          {b.titleArabic}
                                        </span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => handleIndexBookToggle(b)}
                                        className={`px-2 py-0.5 rounded-lg text-[10px] font-black cursor-pointer transition shrink-0 ${
                                          isDownloaded
                                            ? "bg-red-500/10 text-red-600 hover:bg-red-500/20"
                                            : "bg-[#deab65]/20 dark:bg-[var(--sk-accent-bright)]/20 text-[var(--sk-accent-deep)] hover:bg-[#deab65]/30 dark:hover:bg-[var(--sk-accent-bright)]/30"
                                        }`}
                                      >
                                        {isDownloaded ? "حذف" : "تحميل"}
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </>
                      ) : (
                        /* Online Mode Indicator */
                        <div className="py-3 px-2 text-center space-y-1.5">
                          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#deab65]/15 dark:bg-[var(--sk-accent-bright)]/15 text-[var(--sk-on-accent)] text-[11px] font-extrabold border border-[#deab65]/35 dark:border-[var(--sk-accent-bright)]/35">
                            <Wifi className="w-3.5 h-3.5 text-[var(--sk-accent-bright)]" />
                            <span>البحث داخل الكتب المحملة</span>
                          </div>
                          <p className="text-[11px] text-[var(--sk-label2)] font-bold leading-relaxed pt-0.5">
                            يتم البحث في السيرفر محلي عبر كافة كتب الأحاديث النبوية المتاحة.
                          </p>
                        </div>
                      )}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </form>

            {/* Category Filter Pills */}
            <div className="flex items-center justify-between gap-2 overflow-x-auto pb-1 no-scrollbar">
              <div className="flex items-center gap-2">
                {[
                  { id: "all", label: `جميع الكتب (${books.length})` },
                  { id: "الكتب الستة", label: "الكتب الستة" },
                  { id: "الموطآت والمسانيد", label: "الموطأ والمسند" },
                  { id: "كتب إضافية", label: "كتب إضافية" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setLibraryFilter(tab.id)}
                    className={`px-4 py-2 text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                      libraryFilter === tab.id
                        ? "cut-crystal-capsule-gold"
                        : "cut-crystal-capsule text-[var(--sk-espresso2)] hover:text-[var(--sk-label)]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="text-xs font-bold text-[var(--sk-label2)] whitespace-nowrap px-2">
                {filteredBooks.length} كتب متاحة
              </div>
            </div>

            {/* Loading & Error States */}
            {loadingBooks && (
              <div className="py-20 text-center space-y-3">
                <SakeenahLineSpinner size={40} color="var(--sk-accent-bright)" label="جارٍ تحميل فهرس الكتب" className="mx-auto" />
                <p className="text-sm font-bold text-[var(--sk-label2)]">جاري تحميل فهرس الكتب الشريفة...</p>
              </div>
            )}

            {booksError && books.length === 0 && (
              <div className="p-6 cut-crystal-satin border border-rose-300 text-rose-900 text-center space-y-3">
                <p className="text-sm font-bold">{booksError}</p>
                <button
                  onClick={() => void checkOfflineStats(books)}
                  className="px-4 py-2 cut-crystal-capsule bg-rose-700 text-white text-xs font-bold hover:bg-rose-800 transition inline-flex items-center gap-2"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>إعادة المحاولة</span>
                </button>
              </div>
            )}

            {/* Books Grid */}
            {!loadingBooks && (!booksError || books.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredBooks.map((book) => {
                  const isDownloaded = downloadStats[book.id];
                  const isDownloadingThisBook = isIndexing && downloadingBookId === book.id;
                  const currentPct = bookProgressMap[book.id] ?? indexingProgress;
                  const hasCoverImage = Boolean(book.coverImage);
                  const downloadError = downloadErrorMap[book.id];

                  // ═══════════════════════════════════════════════════════════════
                  // حالة «الكتاب منزّل»: البطاقة الأصلية حرفيًا، ناقص كتلة زر التنزيل
                  // القديمة فقط (التي كانت لا تظهر أصلًا بعد التنزيل).
                  // ═══════════════════════════════════════════════════════════════
                  if (isDownloaded) {
                    return (
                      <motion.div
                        key={book.id}
                        whileHover={{ y: -3 }}
                        className={`group relative overflow-hidden rounded-[26px] p-5 flex flex-col justify-between transition-all duration-500 shadow-md ${
                          hasCoverImage
                            ? "border border-[#deab65]/40 dark:border-[var(--sk-accent-bright)]/40 text-[var(--sk-bg3)] dark:text-[#fdfcfb]"
                            : "cut-crystal-satin text-[var(--sk-label)]"
                        }`}
                      >
                        {/* Background Cover Image with 4:3 preservation, Dark Gradient & Film Grain Overlay */}
                        {hasCoverImage && (
                          <>
                            <img
                              src={book.coverImage}
                              alt={book.titleArabic}
                              width={1200}
                              height={900}
                              loading="eager"
                              decoding="async"
                              fetchPriority={book.id === "bukhari" || book.id === "muslim" ? "high" : "auto"}
                              referrerPolicy="no-referrer"
                              className="absolute inset-0 w-full h-full object-cover object-center transform group-hover:scale-105 transition-transform duration-700 ease-out z-0"
                            />
                            {/* Multi-layered Vignette & Contrast Gradients for text legibility with high illustration clarity */}
                            <div className="absolute inset-0 bg-gradient-to-t from-[#1a0f0a]/85 dark:from-[var(--sk-espresso-end)]/85 via-[#1a0f0a]/45 dark:via-[var(--sk-espresso-end)]/45 to-[#1a0f0a]/25 dark:to-[var(--sk-espresso-end)]/25 z-1" />
                            <div className="absolute inset-0 border border-[#deab65]/25 dark:border-[var(--sk-accent-bright)]/25 rounded-[26px] pointer-events-none z-2" />
                            <div className="pointer-events-none absolute inset-3 z-[3] rounded-[24px] border border-[#f7dfb4]/15 dark:border-[var(--sk-champagne)]/15 bg-[#2b1a10]/28 dark:bg-[var(--sk-shade)]/28 backdrop-blur-[2px]" />
                          </>
                        )}

                        <div className="space-y-3 relative z-10">
                          {/* Top Header of Card */}
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0 flex-1">
                              <h2
                                className={`text-lg font-black font-display transition leading-snug ${
                                  hasCoverImage
                                    ? "text-[#fefefe] group-hover:text-[var(--sk-accent-bright)] drop-shadow-sm"
                                    : "text-[var(--sk-label)] group-hover:text-[var(--sk-accent-bright)]"
                                }`}
                              >
                                {book.titleArabic}
                              </h2>
                              <p
                                className={`text-xs font-bold ${
                                  hasCoverImage ? "text-[#e6dccf]/90 dark:text-[#e6dccf]/90" : "text-[var(--sk-label2)]"
                                }`}
                              >
                                {book.authorArabic} ({book.authorDeath})
                              </p>
                            </div>

                          </div>

                          {/* Description */}
                          <p
                            className={`text-xs leading-relaxed line-clamp-3 font-serif ${
                              hasCoverImage ? "text-[#f2ebe1]/90" : "text-[var(--sk-espresso2)]"
                            }`}
                          >
                            {book.description}
                          </p>

                          {/* Stats Badges */}
                          <div className="flex items-center gap-2 pt-1">
                            <div
                              className={`px-3 py-1 text-[11px] font-bold rounded-full backdrop-blur-md ${
                                hasCoverImage
                                  ? "bg-white/15 text-[var(--sk-bg3)] dark:text-[#fdfcfb] border border-white/20"
                                  : "cut-crystal-capsule text-[var(--sk-label)]"
                              }`}
                            >
                              {book.hadithsCount.toLocaleString("ar-EG")} حديثًا
                            </div>
                            <div
                              className={`px-3 py-1 text-[11px] font-bold rounded-full backdrop-blur-md ${
                                hasCoverImage
                                  ? "bg-white/10 text-[var(--sk-sep)] dark:text-[#e6dccf]/85 border border-white/15"
                                  : "cut-crystal-capsule text-[var(--sk-espresso2)]"
                              }`}
                            >
                              {book.chaptersCount} بابًا
                            </div>
                          </div>
                        </div>

                        {/* Footer Action Button */}
                        <div
                          className={`pt-4 mt-4 relative z-10 ${
                            hasCoverImage
                              ? "border-t border-white/15"
                              : "border-t border-[#2b1a10]/10 dark:border-[var(--sk-label)]/10"
                          }`}
                        >
                          <button
                            onClick={() => handleOpenBook(book)}
                            className="w-full py-2.5 px-4 cut-crystal-capsule-gold text-xs font-extrabold transition flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                          >
                            <BookText className="w-4 h-4 text-[var(--sk-label)]" />
                            <span>فتح وتصفح الكتاب</span>
                          </button>
                        </div>
                      </motion.div>
                    );
                  }

                  // حالة «الكتاب غير منزّل»: نفس البطاقة الأصلية تمامًا (الإطار،
                  // الغلاف، التدرجات، الحواف). يبقى منها اسم الكتاب وحده — في
                  // المنتصف — ومنطقة الإجراء تحمل عناصر التنزيل من المرجع.
                  // المحتوى الأخف يجعل البطاقة تنكمش بارتفاع طبيعي متوسط بلا
                  // فراغات معلّقة.
                  // ═══════════════════════════════════════════════════════════════
                  return (
                    <motion.div
                      key={book.id}
                      whileHover={{ y: -3 }}
                      className={`group relative overflow-hidden rounded-[26px] px-5 flex flex-col transition-all duration-500 shadow-md ${
                        hasCoverImage
                          ? "border border-[#deab65]/40 dark:border-[var(--sk-accent-bright)]/40 text-[var(--sk-bg3)] dark:text-[#fdfcfb]"
                          : "cut-crystal-satin text-[var(--sk-label)]"
                      }`}
                    >
                      {/* Background Cover Image with 4:3 preservation, Dark Gradient & Film Grain Overlay */}
                      {hasCoverImage && (
                        <>
                          <img
                            src={book.coverImage}
                            alt={book.titleArabic}
                            width={1200}
                            height={900}
                            loading="eager"
                            decoding="async"
                            fetchPriority={book.id === "bukhari" || book.id === "muslim" ? "high" : "auto"}
                            referrerPolicy="no-referrer"
                            className="absolute inset-0 w-full h-full object-cover object-center transform group-hover:scale-105 transition-transform duration-700 ease-out z-0"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-[#1a0f0a]/85 dark:from-[var(--sk-espresso-end)]/85 via-[#1a0f0a]/45 dark:via-[var(--sk-espresso-end)]/45 to-[#1a0f0a]/25 dark:to-[var(--sk-espresso-end)]/25 z-1" />
                          <div className="absolute inset-0 border border-[#deab65]/25 dark:border-[var(--sk-accent-bright)]/25 rounded-[26px] pointer-events-none z-2" />
                          <div className="pointer-events-none absolute inset-3 z-[3] rounded-[24px] border border-[#f7dfb4]/15 dark:border-[var(--sk-champagne)]/15 bg-[#2b1a10]/28 dark:bg-[var(--sk-shade)]/28 backdrop-blur-[2px]" />
                        </>
                      )}

                      {/* الاسم في منتصف المساحة العلوية بين حد البطاقة والفاصل. */}
                      <div className="relative z-10 grid flex-1 place-items-center px-1 py-9">
                        <h2
                          className={`text-center text-xl sm:text-2xl font-black font-display leading-snug transition ${
                            hasCoverImage
                              ? "text-[#fefefe] group-hover:text-[var(--sk-accent-bright)] drop-shadow-sm"
                              : "text-[var(--sk-label)] group-hover:text-[var(--sk-accent-bright)]"
                          }`}
                        >
                          {book.titleArabic}
                        </h2>
                      </div>

                      {/* منطقة الإجراء: بعناصر المرجع — زر / تقدم + إيقاف / خطأ */}
                      <div className="relative z-10">
                        <div
                          className={`mb-4 h-px ${
                            hasCoverImage ? "bg-white/15" : "bg-[#2b1a10]/10 dark:bg-[var(--sk-label)]/10"
                          }`}
                        />

                        {isDownloadingThisBook ? (
                          /* ── حالة التنزيل: شريط + نسبة + إيقاف ── */
                          <div className="space-y-2.5">
                            <div
                              className={`flex items-baseline justify-between text-[12.5px] ${
                                hasCoverImage ? "text-[#f2ebe1]/85" : "text-[var(--sk-label2)]"
                              }`}
                            >
                              <span className="font-bold">{indexingStatusText || "جارٍ التنزيل"}</span>
                              <b className="text-[13px] font-black tabular-nums text-[var(--sk-accent-bright)]">
                                {currentPct}%
                              </b>
                            </div>
                            <div className="flex items-center gap-3">
                              <div
                                className="relative h-[5px] flex-1 overflow-hidden rounded-[9px] bg-white/25 dark:bg-white/20"
                                role="progressbar"
                                aria-label="تقدم تنزيل الكتاب"
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={currentPct}
                              >
                                <div
                                  className="absolute inset-y-0 start-0 rounded-[9px] bg-[var(--sk-accent-bright)] transition-[width] duration-300 ease-linear"
                                  style={{ width: `${currentPct}%` }}
                                />
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCancelDownload(book);
                                }}
                                aria-label="إيقاف التنزيل"
                                className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full bg-white/16 text-white transition-transform duration-200 active:scale-90 hover:bg-white/25"
                              >
                                <svg
                                  viewBox="0 0 24 24"
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5 fill-current"
                                >
                                  <rect x="5" y="5" width="14" height="14" rx="4" />
                                </svg>
                              </button>
                            </div>
                          </div>
                        ) : downloadError ? (
                          /* ── حالة الخطأ: نفس النص والزر، داخل البطاقة ── */
                          <div className="space-y-2.5">
                            <p
                              className={`flex items-start gap-2 text-[12.5px] leading-[1.85] ${
                                hasCoverImage ? "text-[#FF9230]" : "text-[#b45309]"
                              }`}
                            >
                              <svg
                                viewBox="0 0 24 24"
                                aria-hidden="true"
                                className="mt-[3px] h-[17px] w-[17px] shrink-0 fill-none stroke-current"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <circle cx="12" cy="12" r="9" />
                                <path d="M12 7.8v5M12 16.2v.01" />
                              </svg>
                              <span>{downloadError}</span>
                            </p>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleIndexBookToggle(book);
                              }}
                              className="flex h-[38px] w-full items-center justify-center gap-2 rounded-full bg-[var(--sk-accent-bright)] text-[14.5px] font-bold text-[var(--sk-on-espresso)] transition-transform duration-200 active:scale-[0.97]"
                            >
                              <svg
                                viewBox="0 0 24 24"
                                aria-hidden="true"
                                className="h-[18px] w-[18px] fill-none stroke-current"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" />
                              </svg>
                              <span>إعادة التنزيل</span>
                            </button>
                          </div>
                        ) : (
                          /* ── حالة الخمول: زر التنزيل من المرجع حرفيًا ── */
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleIndexBookToggle(book);
                            }}
                            className="flex h-[38px] w-full items-center justify-center gap-[9px] rounded-full bg-[var(--sk-accent-bright)] text-[14.5px] font-bold text-[var(--sk-on-espresso)] transition-transform duration-200 active:scale-[0.97]"
                          >
                            <svg
                              viewBox="0 0 24 24"
                              aria-hidden="true"
                              className="h-5 w-5 fill-none stroke-current"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M12 4v10.5M7.5 10.5 12 15l4.5-4.5M5.5 20h13" />
                            </svg>
                            <span>تنزيل الكتاب</span>
                          </button>
                        )}
                        <div className="h-5" />
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </motion.div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            VIEW 2: BOOK READER VIEW (تصفح وتدقيق أحاديث الكتاب)
            ════════════════════════════════════════════════════════════════ */}
        {viewMode === "book_reader" && selectedBook && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">

            {/* Header Toolbar Card */}
            <div className="p-5 cut-crystal-panel rounded-[26px] space-y-4 relative z-10">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                {/* Book Title & Author Info */}
                <div className="space-y-1 text-right flex-1 min-w-0">
                  <h2 className="text-2xl font-black text-[var(--sk-label)] font-display tracking-tight leading-tight">
                    {selectedBook.titleArabic}
                  </h2>
                  <p className="text-[13px] font-bold text-[#7f6a55]/90 dark:text-[var(--sk-label2)]/90">
                    {selectedBook.authorArabic}
                  </p>
                </div>

                {/* Left side actions: Search Bar & Jump to Hadith */}
                <div className="flex flex-wrap items-center gap-2 sm:self-center shrink-0">
                  {/* Reader Search input (Only visible when not on all chapters) */}
                  {activeChapterId !== "all" && (
                    <form onSubmit={handleReaderSearchSubmit} className="relative w-full sm:w-60">
                      <div className="cut-crystal-input flex items-center px-3 py-1.5">
                        <Search className="w-3.5 h-3.5 text-[var(--sk-label2)] ml-2 shrink-0" />
                        <input
                          type="text"
                          value={readerSearch}
                          onChange={(e) => setReaderSearch(e.target.value)}
                          placeholder="بحث داخل الباب الحالي..."
                          className="w-full bg-transparent border-none text-xs text-[var(--sk-label)] placeholder-[#7f6a55]/60 dark:placeholder-[var(--sk-label2)]/60 focus:outline-none"
                        />
                      </div>
                    </form>
                  )}

                  {/* Jump to Hadith Number Form (Only visible when on all chapters) */}
                  {activeChapterId === "all" && (
                    <form onSubmit={handleJumpToHadith} className="flex items-center gap-1.5">
                      <div className="cut-crystal-input flex items-center px-3 py-1.5">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={jumpHadithNum}
                          onChange={(e) => setJumpHadithNum(e.target.value)}
                          placeholder="رقم الحديث..."
                          className="w-20 bg-transparent border-none text-xs text-[var(--sk-label)] placeholder-[#7f6a55]/60 dark:placeholder-[var(--sk-label2)]/60 focus:outline-none text-center"
                        />
                      </div>
                      <button
                        type="submit"
                        className="px-3.5 py-1.5 cut-crystal-capsule-gold text-xs font-bold transition cursor-pointer"
                      >
                        انتقال
                      </button>
                    </form>
                  )}
                </div>
              </div>

              {/* Lower Section: one stable books capsule with its portaled adjacent chapters card */}
              <div className="flex items-center justify-start pt-3 border-t border-[#2b1a10]/10 dark:border-[var(--sk-label)]/10">
                <div className="relative z-[60] shrink-0">
                  <button
                    ref={booksTriggerRef}
                    onClick={() => {
                      setShowBookDrawer((open) => !open);
                      setShowChapterDrawer(false);
                    }}
                    className="px-3.5 py-2 cut-crystal-capsule bg-[#deab65]/10 dark:bg-[var(--sk-accent-bright)]/10 hover:bg-[#deab65]/20 dark:hover:bg-[var(--sk-accent-bright)]/20 text-[12.5px] font-bold text-[var(--sk-on-accent)] border border-[#deab65]/35 dark:border-[var(--sk-accent-bright)]/35 flex items-center gap-2 cursor-pointer active:scale-95 transition-all shadow-3xs"
                    title="فتح فهرس الكتب"
                    aria-expanded={showBookDrawer || showChapterDrawer}
                  >
                    <span className="text-[var(--sk-accent-deep)]">الكتب:</span>
                    <span className="font-extrabold max-w-[100px] sm:max-w-[140px] truncate">
                      {activeInnerBookId === "all" ? "جميع الكتب" : innerBooks.find((b) => b.id === activeInnerBookId)?.title || ""}
                    </span>
                    <ChevronDown className={`w-3.5 h-3.5 text-[#8a6a3d]/80 dark:text-[var(--sk-accent-deep)]/80 transition-transform ${showBookDrawer ? "rotate-180" : ""}`} />
                  </button>

                  {typeof document !== "undefined" && createPortal(
                    <>
                      <AnimatePresence>
                        {(showBookDrawer || showChapterDrawer) && (
                          <motion.div
                            key="hadith-menu-backdrop"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="fixed inset-0 z-[100] cursor-default"
                            onClick={() => { setShowBookDrawer(false); setShowChapterDrawer(false); }}
                          />
                        )}
                      </AnimatePresence>

                      <AnimatePresence>
                        {showBookDrawer && (
                          <motion.div
                            ref={booksMenuRef}
                            key="hadith-books-menu"
                            initial={{ opacity: 0, y: -5, scale: 0.94 }}
                            animate={{ opacity: menuPosition ? 1 : 0, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -3, scale: 0.98 }}
                            transition={{ type: "spring", stiffness: 500, damping: 38, mass: 0.78 }}
                            className="hadith-menu-surface fixed z-[110] overflow-hidden flex flex-col max-h-[min(380px,calc(100dvh-24px))] rounded-[18px] text-right origin-top-right"
                            style={{
                              top: menuPosition?.books.top ?? 0,
                              left: menuPosition?.books.left ?? 0,
                              width: menuPosition?.books.width ?? 0,
                              visibility: menuPosition ? "visible" : "hidden",
                            }}
                            dir="rtl"
                          >
                            <div className="relative z-[2] px-2.5 pt-2.5 pb-1.5 shrink-0">
                              <div className="cut-crystal-input flex items-center px-2.5 py-1">
                                <Search className="w-3.5 h-3.5 text-[var(--sk-label2)] ml-1.5 shrink-0" />
                                <input
                                  type="text"
                                  value={bookSearchQuery}
                                  onChange={(e) => setBookSearchQuery(e.target.value)}
                                  placeholder="تصفية فهرس الكتب..."
                                  className="w-full bg-transparent border-none text-[12px] text-[var(--sk-label)] placeholder-[var(--sk-label2)] focus:outline-none"
                                />
                              </div>
                            </div>
                            <div className="relative flex-1 overflow-y-auto px-2 pt-1 pb-2 space-y-1.5 player-hide-scrollbar max-h-[300px]">
                              {!bookSearchQuery && (
                                <button
                                  ref={(node) => { bookRowsRef.current.all = node; }}
                                  onClick={() => void handleInnerBookSelect("all")}
                                  className={`w-full p-2.5 rounded-[8px] text-right text-xs font-bold transition flex items-center justify-between border ${activeInnerBookId === "all" ? "bg-[var(--sk-selection)] text-[var(--sk-accent-deep)] border-[var(--sk-tint-border)]" : "hover:bg-[var(--sk-fill4)] text-[var(--sk-label)] border-transparent"}`}
                                >
                                  <span>عرض جميع الكتب</span>
                                  <Check className={`w-3.5 h-3.5 ${activeInnerBookId === "all" ? "opacity-100 text-[var(--sk-accent)]" : "opacity-0"}`} />
                                </button>
                              )}
                              {innerBooks.filter((b) => !bookSearchQuery.trim() || b.title.includes(bookSearchQuery.trim())).map((innerBook) => (
                                <button
                                  key={innerBook.id}
                                  ref={(node) => { bookRowsRef.current[innerBook.id] = node; }}
                                  onClick={() => void handleInnerBookSelect(innerBook.id)}
                                  className={`w-full p-2.5 rounded-[8px] text-right text-xs font-bold transition flex items-center justify-between border ${activeInnerBookId === innerBook.id ? "bg-[var(--sk-selection)] text-[var(--sk-accent-deep)] border-[var(--sk-tint-border)]" : "hover:bg-[var(--sk-fill4)] text-[var(--sk-label)] border-transparent"}`}
                                >
                                  <div className="space-y-0.5 max-w-[85%] text-right min-w-0">
                                    <span className="block truncate">{innerBook.title}</span>
                                    {innerBook.hadithCount !== undefined && <span className="text-[9.5px] font-normal text-[var(--sk-label2)]">({innerBook.hadithCount} أحاديث)</span>}
                                  </div>
                                  <Check className={`w-3.5 h-3.5 shrink-0 ${activeInnerBookId === innerBook.id ? "opacity-100 text-[var(--sk-accent)]" : "opacity-0"}`} />
                                </button>
                              ))}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>

                      <AnimatePresence>
                        {showChapterDrawer && (
                          <motion.div
                            ref={chaptersMenuRef}
                            key="hadith-chapters-menu"
                            initial={{ opacity: 0, x: -7, scale: 0.94 }}
                            animate={{ opacity: menuPosition ? 1 : 0, x: 0, scale: 1 }}
                            exit={{ opacity: 0, x: -4, scale: 0.98 }}
                            transition={{ type: "spring", stiffness: 500, damping: 38, mass: 0.78 }}
                            className="hadith-menu-surface fixed z-[111] overflow-hidden flex flex-col max-h-[min(380px,calc(100dvh-24px))] rounded-[18px] text-right origin-top-left"
                            style={{
                              top: menuPosition?.chapters.top ?? 0,
                              left: menuPosition?.chapters.left ?? 0,
                              width: menuPosition?.chapters.width ?? 0,
                              visibility: menuPosition ? "visible" : "hidden",
                            }}
                            dir="rtl"
                          >
                            <div className="relative z-[2] px-2.5 pt-2.5 pb-1.5 shrink-0">
                              <div className="cut-crystal-input flex items-center px-2.5 py-1">
                                <Search className="w-3.5 h-3.5 text-[var(--sk-label2)] ml-1.5 shrink-0" />
                                <input
                                  type="text"
                                  value={chapterSearchQuery}
                                  onChange={(e) => setChapterSearchQuery(e.target.value)}
                                  placeholder="تصفية أبواب الفهرس..."
                                  className="w-full bg-transparent border-none text-[12px] text-[var(--sk-label)] placeholder-[var(--sk-label2)] focus:outline-none"
                                />
                                {chapterSearchQuery && <button onClick={() => setChapterSearchQuery("")} className="text-[var(--sk-label2)] hover:text-[var(--sk-label)] mr-1"><X className="w-3 h-3" /></button>}
                              </div>
                            </div>
                            <div className="relative flex-1 overflow-y-auto px-2 pt-1 pb-2 space-y-1.5 player-hide-scrollbar max-h-[300px]">
                              {!chapterSearchQuery && (
                                <button
                                  onClick={() => { handleChapterSelect("all"); setShowChapterDrawer(false); }}
                                  className={`w-full p-2.5 rounded-[8px] text-right text-xs font-bold transition flex items-center justify-between border ${activeChapterId === "all" ? "bg-[var(--sk-selection)] text-[var(--sk-accent-deep)] border-[var(--sk-tint-border)]" : "hover:bg-[var(--sk-fill4)] text-[var(--sk-label)] border-transparent"}`}
                                >
                                  <span>عرض جميع الأبواب</span>
                                  <Check className={`w-3.5 h-3.5 ${activeChapterId === "all" ? "opacity-100 text-[var(--sk-accent)]" : "opacity-0"}`} />
                                </button>
                              )}
                              {loadingChapters ? (
                                <div className="py-8 flex items-center justify-center gap-2 text-xs font-bold text-[var(--sk-label2)]">
                                  <SakeenahLineSpinner size={32} color="var(--sk-accent-bright)" label="جارٍ تحميل فهرس الأبواب" />
                                  <span>جاري تحميل الفهرس...</span>
                                </div>
                              ) : (
                                chapters.filter((ch) => !chapterSearchQuery.trim() || ch.title.toLowerCase().includes(chapterSearchQuery.trim().toLowerCase())).map((ch) => (
                                  <button
                                    key={ch.id}
                                    onClick={() => { handleChapterSelect(ch.id); setShowChapterDrawer(false); }}
                                    className={`w-full p-2.5 rounded-[8px] text-right text-xs font-bold transition flex items-center justify-between border ${activeChapterId === ch.id ? "bg-[var(--sk-selection)] text-[var(--sk-accent-deep)] border-[var(--sk-tint-border)]" : "hover:bg-[var(--sk-fill4)] text-[var(--sk-label)] border-transparent"}`}
                                  >
                                    <div className="space-y-0.5 max-w-[85%] text-right min-w-0">
                                      <span className="block truncate">{ch.title}</span>
                                      {ch.hadithCount !== undefined && ch.hadithCount > 0 && <span className={`text-[9.5px] font-normal ${activeChapterId === ch.id ? "text-[var(--sk-accent)]" : "text-[var(--sk-label2)]"}`}>({ch.hadithCount} أحاديث)</span>}
                                    </div>
                                    <Check className={`w-3.5 h-3.5 shrink-0 ${activeChapterId === ch.id ? "opacity-100 text-[var(--sk-accent)]" : "opacity-0"}`} />
                                  </button>
                                ))
                              )}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </>,
                    document.body,
                  )}
                </div>
              </div>
            </div>

            {/* Hadiths Content Loading & Error */}
            {loadingHadiths && (
              <div className="py-20 text-center space-y-3">
                <SakeenahLineSpinner size={40} color="var(--sk-accent-bright)" label="جارٍ تحميل الأحاديث" className="mx-auto" />
                <p className="text-sm font-bold text-[var(--sk-label2)]">جاري تحميل الأحاديث الشريفة...</p>
              </div>
            )}

            {hadithsError && (
              <div className="p-6 cut-crystal-satin border border-rose-300 text-rose-900 text-center space-y-3">
                <p className="text-sm font-bold">{hadithsError}</p>
                <button
                  onClick={() => fetchHadiths(selectedBook.id, activeChapterId, page, readerSearch)}
                  className="px-4 py-2 cut-crystal-capsule bg-rose-700 text-white text-xs font-bold transition inline-flex items-center gap-2"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>إعادة المحاولة</span>
                </button>
              </div>
            )}

            {/* Hadiths Cards List */}
            {!loadingHadiths && !hadithsError && (
              <div className="hadith-reader-cards space-y-4">
                {hadiths.length === 0 ? (
                  <div className="hadith-reader-empty py-16 cut-crystal-satin text-center space-y-2 rounded-[26px]">
                    <p className="text-sm font-bold text-[var(--sk-label2)]">لم يتم العثور على أحاديث تطابق بحثك.</p>
                    <button
                      onClick={() => {
                        setReaderSearch("");
                        setActiveChapterId("all");
                        fetchHadiths(selectedBook.id, "all", 1, "");
                      }}
                      className="px-4 py-1.5 cut-crystal-capsule bg-[var(--sk-espresso-fill)] text-[var(--sk-on-espresso)] text-xs font-bold"
                    >
                      إعادة ضبط
                    </button>
                  </div>
                ) : (
                  hadiths.map((hadith, idx) => {
                    const bookmarked = isBookmarked(hadith);
                    const isSpeaking = speakingHadithNum === hadith.hadithnumber;
                    const isCopied = copiedId === `${hadith.bookId}_${hadith.hadithnumber}`;

                    return (
                      <motion.div
                        key={`${hadith.bookId}_${hadith.hadithnumber}_${idx}`}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.15, delay: idx * 0.02 }}
                        className="hadith-reader-card cut-crystal-satin rounded-[26px] p-5 md:p-6 space-y-4"
                      >
                        {/* Hadith Header */}
                        <div className="flex items-start justify-between gap-3 border-b border-[#2b1a10]/10 dark:border-[var(--sk-label)]/10 pb-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-3 py-1 rounded-full bg-[var(--sk-espresso-fill)] text-[var(--sk-on-espresso)] text-xs font-extrabold shadow-xs">
                              حديث رقم: [{hadith.hadithnumber}]
                            </span>
                            <span className="text-xs font-bold text-[var(--sk-espresso2)] px-3 py-1 cut-crystal-capsule">
                              {hadith.chapterTitle}
                            </span>
                            {hadith.grade && (
                              <span
                                className={`text-[11px] font-extrabold px-3 py-1 rounded-full border ${
                                  hadith.grade.includes("صحيح") || hadith.grade.includes("Sahih")
                                    ? "bg-[#deab65]/20 dark:bg-[var(--sk-accent-bright)]/20 text-[var(--sk-on-accent)] border-[#deab65]/40 dark:border-[var(--sk-accent-bright)]/40"
                                    : "bg-amber-950/10 text-amber-900 border-amber-800/30 dark:bg-amber-100/12 dark:text-amber-100 dark:border-amber-200/25"
                                }`}
                              >
                                {localizeHadithGrade(hadith.grade)}
                              </span>
                            )}
                          </div>

                        </div>

                        {/* Hadith Text with Quran/Traditional Typography */}
                        <div
                          style={{ fontSize: `${fontSize}px` }}
                          className="font-serif text-[#1c120a] dark:text-[var(--sk-label)] leading-[2.2] text-justify font-normal tracking-tight px-1"
                        >
                          {hadith.text?.trim() ? (
                            hadith.text
                          ) : (
                            <span className="text-sm font-sans text-[var(--sk-label2)] leading-loose">
                              هذا السجل موجود في الإصدار العربي الموحّد للمصدر، لكن النص العربي غير متوفر له في ملف المصدر الحالي.
                            </span>
                          )}
                        </div>

                        {/* Hadith Action Bar */}
                        <div className="pt-3 border-t border-[#2b1a10]/10 dark:border-[var(--sk-label)]/10 flex flex-wrap items-center justify-between gap-3 text-xs">
                          {/* Left: Standard Actions */}
                          <div className="flex items-center gap-1.5">
                            {/* Sakeenah AI attachment button */}
                            <button
                              onClick={() => onAskSakeenah?.(hadith)}
                              className="p-2.5 cut-crystal-capsule sk-rim transition cursor-pointer flex items-center justify-center text-[var(--sk-espresso2)] hover:text-[var(--sk-label)]"
                              title="اسأل سكينة AI عن الحديث"
                              aria-label="إرفاق الحديث مع سكينة AI"
                            >
                              <Sparkles className="w-4 h-4 text-[var(--sk-accent-bright)]" />
                            </button>

                            {/* Copy button */}
                            <button
                              onClick={() => handleCopyHadith(hadith)}
                              className={`p-2.5 cut-crystal-capsule sk-rim transition cursor-pointer flex items-center justify-center text-[var(--sk-espresso2)] hover:text-[var(--sk-label)] ${
                                isCopied ? "bg-[#deab65]/20 dark:bg-[var(--sk-accent-bright)]/20 text-[var(--sk-on-accent)] border-[#deab65]/40 dark:border-[var(--sk-accent-bright)]/40" : ""
                              }`}
                              title="نسخ الحديث الشريف"
                            >
                              {isCopied ? <Check className="w-4 h-4 text-[var(--sk-accent-bright)]" /> : <Copy className="w-4 h-4 text-[var(--sk-accent-bright)]" />}
                            </button>

                            {/* Share button */}
                            <button
                              onClick={() => handleShareHadith(hadith)}
                              className="p-2.5 cut-crystal-capsule sk-rim text-[var(--sk-espresso2)] hover:text-[var(--sk-label)] transition cursor-pointer flex items-center justify-center"
                              title="مشاركة الحديث"
                            >
                              <Share2 className="w-4 h-4 text-[var(--sk-accent-bright)]" />
                            </button>

                            {/* Report Typo / Note button */}
                            <button
                              onClick={() => setReportingHadith(hadith)}
                              className="px-3 py-1.5 cut-crystal-capsule sk-rim text-rose-800 hover:bg-rose-50/50 transition cursor-pointer flex items-center gap-1.5 text-[11px] font-bold"
                              title="الإبلاغ عن تصحيح في التشكيل أو النص"
                            >
                              <Flag className="w-3.5 h-3.5 text-rose-600" />
                              <span className="hidden sm:inline">بلاغ تصحيح</span>
                            </button>

                            {/* زر الحفظ — انتقل من رأس البطاقة إلى شريط الأدوات السفلي */}
                            <button
                              onClick={() => saveBookmarkToggle(hadith)}
                              className={`p-2.5 transition cursor-pointer flex items-center justify-center rounded-full sk-rim ${
                                bookmarked
                                  ? "cut-crystal-capsule-dark bg-[var(--sk-accent-bright)] text-[var(--sk-on-accent)] dark:text-[var(--sk-on-espresso)]"
                                  : "cut-crystal-capsule text-[var(--sk-espresso2)] hover:text-[var(--sk-label)]"
                              }`}
                              title={bookmarked ? "محفوظ في المفضلة" : "حفظ الحديث"}
                              aria-label={bookmarked ? "إزالة من المحفوظات" : "حفظ الحديث"}
                            >
                              <Bookmark
                                className={`w-4 h-4 ${
                                  bookmarked ? "fill-current" : "text-[var(--sk-accent-bright)]"
                                }`}
                              />
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })
                )}

                {/* Reader Pagination Controls */}
                {totalPages > 1 && (
                  <div className="hadith-reader-pagination flex items-center justify-between gap-3 pt-6 pb-4">
                    <button
                      onClick={() => handlePageChange(page - 1)}
                      disabled={page <= 1}
                      className="px-4 py-2 cut-crystal-capsule text-xs font-bold text-[var(--sk-label)] disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-1"
                    >
                      <ChevronRight className="w-4 h-4" />
                      <span>الصفحة السابقة</span>
                    </button>

                    <div className="text-xs font-extrabold text-[var(--sk-label2)]">
                      صفحة {page} من {totalPages}
                    </div>

                    <button
                      onClick={() => handlePageChange(page + 1)}
                      disabled={page >= totalPages}
                      className="px-4 py-2 cut-crystal-capsule text-xs font-bold text-[var(--sk-label)] disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-1"
                    >
                      <span>الصفحة التالية</span>
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </motion.div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            VIEW 3: BOOKMARKS VIEW (المحفوظات)
            ════════════════════════════════════════════════════════════════ */}
        {viewMode === "bookmarks" && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
            <div className="p-4 cut-crystal-panel rounded-[26px] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BookmarkCheck className="w-5 h-5 text-[var(--sk-accent-bright)]" />
                <h2 className="text-base font-extrabold text-[var(--sk-label)]">قائمة الأحاديث المحفوظة</h2>
              </div>
              <span className="text-xs font-bold text-[var(--sk-label2)]">{bookmarks.length} حديثًا محفوظًا</span>
            </div>

            {bookmarks.length === 0 ? (
              <div className="py-20 text-center cut-crystal-satin rounded-[26px] space-y-3">
                <Bookmark className="w-12 h-12 text-[#7f6a55]/30 dark:text-[var(--sk-label2)]/30 mx-auto" />
                <p className="text-sm font-bold text-[var(--sk-label2)]">لم تقم بحفظ أي أحاديث بعد.</p>
                <button
                  onClick={() => setViewMode("library")}
                  className="px-4 py-2 cut-crystal-capsule bg-[var(--sk-espresso-fill)] text-[var(--sk-on-espresso)] text-xs font-bold"
                >
                  تصفح المكتبة
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {bookmarks.map((bm) => (
                  <div
                    key={bm.id}
                    className="p-4 cut-crystal-satin rounded-[22px] flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-[var(--sk-espresso-fill)] text-[var(--sk-on-espresso)] text-[10px] font-bold">
                          {bm.bookTitle}
                        </span>
                        <span className="text-xs font-bold text-[var(--sk-label2)]">حديث رقم [{bm.hadithnumber}]</span>
                      </div>
                      <p className="text-xs font-serif text-[var(--sk-label)] line-clamp-2">{bm.textSnippet}</p>
                      <p className="text-[10px] text-[var(--sk-label2)]">{bm.chapterTitle}</p>
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                      <button
                        onClick={() => {
                          const bk = books.find((b) => b.id === bm.bookId);
                          if (bk) {
                            handleOpenBook(bk, "all", 1);
                            setReaderSearch(bm.hadithnumber.toString());
                          }
                        }}
                        className="px-3.5 py-1.5 cut-crystal-capsule-gold text-xs font-bold transition cursor-pointer"
                      >
                        الانتقال للحديث
                      </button>
                      <button
                        onClick={() => {
                          const updated = bookmarks.filter((b) => b.id !== bm.id);
                          setBookmarks(updated);
                          localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(updated));
                        }}
                        className="p-2 cut-crystal-capsule text-rose-700 hover:bg-rose-100 transition cursor-pointer"
                        title="حذف من المحفوظات"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            VIEW 4: USER TYPO REPORTS VIEW (سجل ملاحظاتي وبلاغاتي)
            ════════════════════════════════════════════════════════════════ */}
        {viewMode === "reports" && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-3">
            {/* رأس الصفحة: عنوان بكلمتين + عدّاد — بلا تكرار ولا وصف إنشائي */}
            <div className="cut-crystal-panel rounded-[26px] px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-full bg-[var(--sk-espresso-fill)] text-[var(--sk-on-espresso)] grid place-items-center shrink-0">
                  <Flag className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-[15px] font-extrabold leading-tight text-[var(--sk-label)]">
                    ملاحظاتي وبلاغاتي
                  </h2>
                  <p className="text-[10.5px] font-bold text-[var(--sk-label2)] mt-0.5 leading-none">
                    سجل ما دوّنته على النصوص والتشكيل
                  </p>
                </div>
              </div>
              <span className="shrink-0 px-2.5 py-1 rounded-full bg-[var(--sk-espresso-fill)] text-[var(--sk-on-espresso)] text-[10.5px] font-extrabold tabular-nums">
                {reports.length} بلاغ
              </span>
            </div>

            {reports.length === 0 ? (
              <div className="py-16 px-6 text-center cut-crystal-satin rounded-[26px] space-y-2.5">
                <ShieldCheck className="w-10 h-10 text-[var(--sk-accent)]/40 mx-auto" />
                <p className="text-[13px] font-extrabold text-[var(--sk-label)]">لا توجد ملاحظات مسجّلة بعد</p>
                <p className="text-[11px] font-medium leading-relaxed text-[var(--sk-label2)] max-w-[44ch] mx-auto">
                  أثناء تصفح أي حديث، اضغط «بلاغ تصحيح» لتدوين ملحوظة على التشكيل أو اللفظ.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {reports.map((rep) => {
                  // حل وقت العرض: أي بلاغ قديم خُزّن برقم بدل اسم الباب يُعرض باسمه الأصلي.
                  const resolvedChapter = migrateReport(rep).chapterTitle;
                  return (
                    <article
                      key={rep.id}
                      className="cut-crystal-satin rounded-[22px] px-4 py-3 space-y-2.5"
                    >
                      {/* سطر مرجعي واحد: الكتاب · الحديث · الباب */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="px-2 py-0.5 rounded-md bg-[var(--sk-espresso-fill)] text-[var(--sk-on-espresso)] text-[10px] font-extrabold">
                              {rep.bookTitle}
                            </span>
                            <span className="text-[10.5px] font-bold text-[var(--sk-label2)] tabular-nums">
                              حديث {rep.hadithnumber}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-[var(--sk-accent)]/12 text-[var(--sk-accent)] text-[9.5px] font-extrabold">
                              {rep.category}
                            </span>
                          </div>
                          <p className="text-[10.5px] font-bold text-[var(--sk-label2)] truncate">
                            {resolvedChapter}
                          </p>
                        </div>
                        <button
                          onClick={() => handleDeleteReport(rep.id)}
                          aria-label="حذف البلاغ"
                          className="p-1.5 shrink-0 rounded-full text-[var(--sk-label2)] hover:text-[#b4545a] hover:bg-[#b4545a]/10 active:scale-90 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* النص المقتبس: هو محور البطاقة لا هامشها */}
                      <p className="text-[12.5px] font-bold leading-relaxed text-[var(--sk-label)] border-r-2 border-[var(--sk-accent)]/35 pr-2.5">
                        {rep.note}
                      </p>

                      <div className="flex items-center justify-between pt-0.5 text-[9.5px] font-bold text-[var(--sk-label2)]/75">
                        <span>ملاحظة على التشكيل</span>
                        <time className="tabular-nums">
                          {new Date(rep.createdAt).toLocaleDateString("ar-EG")}
                        </time>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </motion.div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            VIEW 5: GLOBAL SEARCH RESULTS VIEW (نتائج البحث الشامل)
            ════════════════════════════════════════════════════════════════ */}
        {viewMode === "search_global" && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
            <div className="p-5 cut-crystal-panel rounded-[26px] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Search className="w-5 h-5 text-[var(--sk-accent-bright)]" />
                  <h2 className="text-lg font-black text-[var(--sk-label)]">نتائج البحث الشامل</h2>
                </div>
                <p className="text-xs text-[var(--sk-label2)] font-bold">
                  البحث عن: <span className="text-[var(--sk-label)] font-black font-serif">"{globalSearchQuery}"</span>
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                <span className="px-3 py-1.5 rounded-full bg-[var(--sk-espresso-fill)] text-[var(--sk-on-espresso)] text-xs font-bold">
                  {globalSearchResults.length} نتائج
                </span>
                {searchMethod === "offline" && Object.values(downloadStats).some(v => v === true) ? (
                  <span className="px-3 py-1.5 rounded-full bg-[#deab65]/20 dark:bg-[var(--sk-accent-bright)]/20 text-[var(--sk-on-accent)] text-[10px] font-black border border-[#deab65]/40 dark:border-[var(--sk-accent-bright)]/40 flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-[var(--sk-accent-bright)]" />
                    <span>محرك محلي ٢٠٠٪</span>
                  </span>
                ) : (
                  <span className="px-3 py-1.5 rounded-full bg-[#2b1a10]/5 dark:bg-[var(--sk-shade)]/5 text-[var(--sk-label2)] text-[10px] font-black border border-[#2b1a10]/10 dark:border-[var(--sk-label)]/10 flex items-center gap-1">
                    <span>بحث سيرفر محلي</span>
                  </span>
                )}
              </div>
            </div>

            {loadingGlobalSearch ? (
              <div className="py-24 text-center space-y-4 cut-crystal-satin rounded-[26px]">
                <SakeenahLineSpinner size={40} color="var(--sk-accent-bright)" label="جارٍ إجراء البحث" className="mx-auto" />
                <p className="text-sm font-bold text-[var(--sk-label2)]">جاري إجراء البحث الفائق في أمهات كتب السنة...</p>
              </div>
            ) : globalSearchResults.length === 0 ? (
              <div className="py-20 text-center cut-crystal-satin rounded-[26px] space-y-4">
                <AlertCircle className="w-12 h-12 text-[#deab65]/40 dark:text-[var(--sk-accent-bright)]/40 mx-auto" />
                <p className="text-sm font-bold text-[var(--sk-label)]">لم نجد أي نتائج مطابقة لعبارة البحث.</p>
                <p className="text-xs text-[var(--sk-label2)] max-w-md mx-auto leading-relaxed text-center">
                  تلميح: جرب كتابة كلمات مفردة أو مرادفات إسلامية (مثل: صلاة، وضوء، غضب، والدين، توبة). خوارزمية محرك البحث قادرة على توسيع مرادفات هذه الكلمات محلي تلقائياً لتغطي عشرات الألفاظ والمشتقات!
                </p>
                <button
                  onClick={() => setViewMode("library")}
                  className="px-5 py-2 cut-crystal-capsule-gold text-xs font-bold transition"
                >
                  العودة لتجربة كلمة أخرى
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {globalSearchResults.map((hadith) => {
                  const isCopied = copiedId === `${hadith.bookId}_${hadith.hadithnumber}`;
                  const isSpeaking = speakingHadithNum === hadith.hadithnumber;

                  return (
                    <div
                      key={`${hadith.bookId}_${hadith.hadithnumber}`}
                      className="p-5 sm:p-6 cut-crystal-satin rounded-[26px] space-y-4 relative overflow-hidden group border border-[#deab65]/10 dark:border-[var(--sk-accent-bright)]/10"
                    >
                      {/* Top Header Row of Hadith Card */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#2b1a10]/5 dark:border-[var(--sk-label)]/5 pb-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2.5 py-0.5 rounded-lg bg-[var(--sk-espresso-fill)] text-[var(--sk-on-espresso)] text-xs font-black">
                            {hadith.bookTitle}
                          </span>
                          <span className="text-xs font-bold text-[var(--sk-accent-bright)]">حديث رقم [{hadith.hadithnumber}]</span>
                          {hadith.grade && (
                            <span className="px-2 py-0.5 rounded bg-[#deab65]/15 dark:bg-[var(--sk-accent-bright)]/15 text-[var(--sk-on-accent)] text-[10px] font-bold border border-[#deab65]/35 dark:border-[var(--sk-accent-bright)]/35">
                              درجة الحديث: {localizeHadithGrade(hadith.grade)}
                            </span>
                          )}
                        </div>

                        <span className="text-[10px] font-bold text-[var(--sk-label2)] text-right">
                          {hadith.chapterTitle}
                        </span>
                      </div>

                      {/* Hadith Text Box with Customizable Font Size */}
                      <div className="py-2">
                        <p
                          className="font-serif leading-loose text-right text-[var(--sk-on-accent)] selection:bg-[#deab65]/20 dark:selection:bg-[var(--sk-accent-bright)]/20"
                          style={{ fontSize: `${fontSize}px`, lineHeight: 1.8 }}
                        >
                          {hadith.text}
                        </p>
                      </div>

                      {/* Tool Actions Row */}
                      <div className="pt-3 border-t border-[#2b1a10]/10 dark:border-[var(--sk-label)]/10 flex flex-wrap items-center justify-between gap-3 text-xs">
                        {/* Left: Standard Actions */}
                        <div className="flex items-center gap-1.5">
                          {/* Sakeenah AI attachment button */}
                          <button
                            onClick={() => onAskSakeenah?.(hadith)}
                            className="p-2.5 cut-crystal-capsule sk-rim transition cursor-pointer flex items-center justify-center text-[var(--sk-espresso2)] hover:text-[var(--sk-label)]"
                            title="اسأل سكينة AI عن الحديث"
                            aria-label="إرفاق الحديث مع سكينة AI"
                          >
                            <Sparkles className="w-4 h-4 text-[var(--sk-accent-bright)]" />
                          </button>

                          {/* Copy button */}
                          <button
                            onClick={() => handleCopyHadith(hadith)}
                            className={`p-2.5 cut-crystal-capsule sk-rim transition cursor-pointer flex items-center justify-center text-[var(--sk-espresso2)] hover:text-[var(--sk-label)] ${
                              isCopied ? "bg-[#deab65]/20 dark:bg-[var(--sk-accent-bright)]/20 text-[var(--sk-on-accent)] border-[#deab65]/40 dark:border-[var(--sk-accent-bright)]/40" : ""
                            }`}
                            title="نسخ الحديث الشريف"
                          >
                            {isCopied ? <Check className="w-4 h-4 text-[var(--sk-accent-bright)]" /> : <Copy className="w-4 h-4 text-[var(--sk-accent-bright)]" />}
                          </button>

                          {/* Share button */}
                          <button
                            onClick={() => handleShareHadith(hadith)}
                            className="p-2.5 cut-crystal-capsule sk-rim text-[var(--sk-espresso2)] hover:text-[var(--sk-label)] transition cursor-pointer flex items-center justify-center"
                            title="مشاركة الحديث"
                          >
                            <Share2 className="w-4 h-4 text-[var(--sk-accent-bright)]" />
                          </button>

                          {/* Report Correction button */}
                          <button
                            onClick={() => {
                              setReportingHadith(hadith);
                              setReportNote("");
                              setReportCategory("خطأ في التشكيل أو الإعراب");
                            }}
                            className="px-3 py-1.5 cut-crystal-capsule sk-rim text-rose-800 hover:bg-rose-50/50 transition cursor-pointer flex items-center gap-1.5 text-[11px] font-bold"
                            title="الإبلاغ عن تصحيح أو ملحوظة"
                          >
                            <Flag className="w-3.5 h-3.5 text-rose-600" />
                            <span className="hidden sm:inline">بلاغ تصحيح</span>
                          </button>

                          {/* زر الحفظ — انتقل من رأس البطاقة إلى شريط الأدوات السفلي */}
                          <button
                            onClick={() => saveBookmarkToggle(hadith)}
                            className={`p-2.5 transition cursor-pointer flex items-center justify-center rounded-full sk-rim ${
                              isBookmarked(hadith)
                                ? "cut-crystal-capsule-dark bg-[var(--sk-accent-bright)] text-[var(--sk-on-accent)] dark:text-[var(--sk-on-espresso)]"
                                : "cut-crystal-capsule text-[var(--sk-espresso2)] hover:text-[var(--sk-label)]"
                            }`}
                            title={isBookmarked(hadith) ? "محفوظ في المفضلة" : "حفظ الحديث"}
                            aria-label={isBookmarked(hadith) ? "إزالة من المحفوظات" : "حفظ الحديث"}
                          >
                            <Bookmark
                              className={`w-4 h-4 ${
                                isBookmarked(hadith) ? "fill-current" : "text-[var(--sk-accent-bright)]"
                              }`}
                            />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {/* Return button at bottom */}
                <div className="pt-6 text-center">
                  <button
                    onClick={() => setViewMode("library")}
                    className="px-6 py-3 cut-crystal-capsule-gold text-xs font-black shadow-md cursor-pointer transition active:scale-95 inline-flex items-center gap-2"
                  >
                    <ChevronRight className="w-4 h-4 text-[var(--sk-label)]" />
                    <span>العودة للمكتبة النبوية</span>
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        )}

      </div>

      {/* ════════════════════════════════════════════════════════════════
          MODAL 1: TYPO / ERROR REPORT MODAL (الإبلاغ عن تصحيح)
          ════════════════════════════════════════════════════════════════ */}
      <AnimatePresence>
        {reportingHadith && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-lg bg-[var(--sk-bg)] cut-crystal-panel rounded-[28px] shadow-2xl overflow-hidden flex flex-col border border-[#deab65]/30 dark:border-[var(--sk-accent-bright)]/30"
            >
              <div className="p-4 border-b border-[#2b1a10]/10 dark:border-[var(--sk-label)]/10 flex items-center justify-between bg-[var(--sk-bg)]">
                <div className="flex items-center gap-2">
                  <Flag className="w-5 h-5 text-amber-700" />
                  <h3 className="text-base font-extrabold text-[var(--sk-label)]">الإبلاغ عن تصحيح في النص أو التشكيل</h3>
                </div>
                <button
                  onClick={() => setReportingHadith(null)}
                  className="p-1.5 cut-crystal-capsule text-[var(--sk-label)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSubmitReport} className="p-5 space-y-4">
                <div className="p-3 cut-crystal-satin rounded-[18px] space-y-1">
                  <p className="text-[11px] font-bold text-[var(--sk-label2)]">
                    {reportingHadith.bookTitle} - حديث رقم [{reportingHadith.hadithnumber}]
                  </p>
                  <p className="text-xs font-serif text-[var(--sk-label)] line-clamp-2">"{reportingHadith.text}"</p>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-[var(--sk-label)]">نوع الملاحظة:</label>
                  <select
                    value={reportCategory}
                    onChange={(e) => setReportCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl cut-crystal-input text-xs text-[var(--sk-label)] focus:outline-none"
                  >
                    <option value="خطأ في التشكيل أو الإعراب">خطأ في التشكيل أو الإعراب</option>
                    <option value="سقط أو زيادة في الكلمات">سقط أو زيادة في الكلمات</option>
                    <option value="خطأ في الترقيم أو اسم الباب">خطأ في الترقيم أو اسم الباب</option>
                    <option value="ملاحظة أخرى">ملاحظة أخرى</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-[var(--sk-label)]">تفاصيل الملاحظة أو التصحيح المقترح:</label>
                  <textarea
                    required
                    rows={3}
                    value={reportNote}
                    onChange={(e) => setReportNote(e.target.value)}
                    placeholder="اكتب التشكيل الصحيح أو الملاحظة بالتفصيل..."
                    className="w-full p-3 rounded-xl cut-crystal-input text-xs text-[var(--sk-label)] placeholder-[#7f6a55]/60 dark:placeholder-[var(--sk-label2)]/60 focus:outline-none"
                  />
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setReportingHadith(null)}
                    className="px-4 py-2 cut-crystal-capsule text-xs font-bold text-[var(--sk-label2)]"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 cut-crystal-capsule-gold text-xs font-bold transition cursor-pointer"
                  >
                    حفظ البلاغ في السجل
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
});

export default HadithBooksScreen;
