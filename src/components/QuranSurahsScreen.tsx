import React, { useMemo, useState, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  ChevronRight,
  Bookmark,
  Download,
  Trash2,
  FolderDown,
  CloudLightning,
  Smartphone,
  BookOpen,
  Clock,
} from "lucide-react";
import type { Reciter, Moshaf } from "@/types/quran";
import { surahNames } from "@/data/surahNames";
import SakeenahLineSpinner from "@/components/SakeenahLineSpinner";
import { vocalizedSurahNames } from "@/data/vocalizedSurahNames";

interface Props {
  reciter: Reciter;
  moshaf: Moshaf;
  onBack: () => void;
  onPlaySurah: (surahId: number, allSurahs: number[]) => void;
  currentlyPlayingId?: number;
  isPlaying: boolean;
  onTriggerTimer?: () => void;
  onReadSurah?: (surahId: number) => void;
  resolveSurahUrl?: (surahId: number) => string;
  showHeader?: boolean;
  showPortfolioHero?: boolean;
}

export default function QuranSurahsScreen({
  reciter,
  moshaf,
  onBack,
  onPlaySurah,
  currentlyPlayingId,
  isPlaying,
  onTriggerTimer,
  onReadSurah,
  resolveSurahUrl,
  showHeader = true,
  showPortfolioHero = false,
}: Props) {
  const [downloadedSurahs, setDownloadedSurahs] = useState<number[]>([]);
  const [downloadingSurahs, setDownloadingSurahs] = useState<number[]>([]);
  const [bookmarkedSurahs, setBookmarkedSurahs] = useState<number[]>([]);
  const [surahToDelete, setSurahToDelete] = useState<number | null>(null);

  const surahIds = useMemo(() => {
    return moshaf.surah_list
      .split(",")
      .map(Number)
      .filter((id) => !isNaN(id) && id > 0);
  }, [moshaf]);

  const getSurahUrl = (surahId: number) =>
    resolveSurahUrl?.(surahId) ?? `${moshaf.server}${surahId.toString().padStart(3, "0")}.mp3`;

  useEffect(() => {
    let mounted = true;
    const checkDownloads = async () => {
      const { isAudioDownloaded } = await import("@/utils/audioCache");
      const downloaded: number[] = [];
      for (const id of surahIds) {
        const url = getSurahUrl(id);
        const isDownloaded = await isAudioDownloaded(url);
        if (isDownloaded) {
          downloaded.push(id);
        }
      }
      if (mounted) {
        setDownloadedSurahs(downloaded);
      }
    };
    checkDownloads();
    return () => {
      mounted = false;
    };
  }, [surahIds, moshaf.server]);

  const handleDownloadToggle = async (surahId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const url = getSurahUrl(surahId);

    if (downloadedSurahs.includes(surahId)) {
      setSurahToDelete(surahId);
    } else {
      if (downloadingSurahs.includes(surahId)) return;

      setDownloadingSurahs((prev) => [...prev, surahId]);
      try {
        const { downloadAudioFile } = await import("@/utils/audioCache");
        await downloadAudioFile(url);
        setDownloadedSurahs((prev) => [...prev, surahId]);
      } catch (error) {
        console.error("Failed to download", error);
      } finally {
        setDownloadingSurahs((prev) => prev.filter((id) => id !== surahId));
      }
    }
  };

  const confirmDelete = async () => {
    if (surahToDelete === null) return;
    const url = getSurahUrl(surahToDelete);
    try {
      const { removeAudioFile } = await import("@/utils/audioCache");
      await removeAudioFile(url);
      setDownloadedSurahs((prev) => prev.filter((id) => id !== surahToDelete));
    } catch (error) {
      console.error("Failed to delete", error);
    } finally {
      setSurahToDelete(null);
    }
  };

  const handleBookmarkToggle = (surahId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (bookmarkedSurahs.includes(surahId)) {
      setBookmarkedSurahs((prev) => prev.filter((id) => id !== surahId));
    } else {
      setBookmarkedSurahs((prev) => [...prev, surahId]);
    }
  };

  return (
    <div
      className="min-h-screen bg-[var(--sk-bg)] text-[var(--sk-label)] flex flex-col font-sans relative overflow-hidden"
      dir="rtl"
    >
      {/* Background elegant overlay */}
      <div className="absolute top-0 right-0 w-full h-[300px] bg-gradient-to-b from-[#b88a4f]/5 dark:from-[var(--sk-accent)]/5 to-transparent pointer-events-none" />

      {/* Floating Header */}
      {showHeader && <div className="desktop-capsule-rail z-40">
        {/* Left bookmark icon */}
        <button className="w-10 h-10 cut-crystal-capsule sk-rim rounded-full flex items-center justify-center shadow-md text-[var(--sk-label2)] active:scale-95 transition-transform pointer-events-auto cursor-pointer">
          <Bookmark size={18} />
        </button>

        {/* Right back button */}
        <button
          onClick={onBack}
          className="w-10 h-10 cut-crystal-capsule sk-rim rounded-full flex items-center justify-center shadow-md text-[var(--sk-label)] active:scale-95 transition-transform pointer-events-auto cursor-pointer"
        >
          <ChevronRight size={20} />
        </button>
      </div>}

      <div className="flex-1 overflow-y-auto hide-scrollbar pt-24">
        {showPortfolioHero ? (
          <>
            {/* Unified Reciter Portfolio Hero — used by Sakeenah Pure Recitations only */}
            <section className="relative isolate -mt-24 h-[min(62svh,520px)] min-h-[360px] overflow-hidden rounded-b-[28px] border border-[#fdfcfb]/10 dark:border-[#fdfcfb]/10 bg-[var(--sk-espresso-fill)] text-[var(--sk-on-espresso)] shadow-[var(--glass-ambient),var(--glass-lensing)]">
              {reciter.photoUrl || reciter.photo ? (
                <img
                  src={reciter.photoUrl || reciter.photo}
                  alt={`صورة ${reciter.name}`}
                  width={1600}
                  height={1000}
                  loading="eager"
                  decoding="async"
                  className="absolute inset-0 h-full w-full object-cover object-[center_24%]"
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[var(--sk-accent-bright)] via-[var(--sk-accent)] to-[var(--sk-shade)]" aria-hidden="true">
                  <span className="font-serif text-[clamp(5rem,18vw,10rem)] font-black text-[#f7dfb4]/80 dark:text-[var(--sk-champagne)]/80">{reciter.name.trim().charAt(0)}</span>
                </div>
              )}
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(222,171,101,0.18),transparent_42%),linear-gradient(180deg,rgba(43,26,16,0.08)_18%,rgba(43,26,16,0.18)_43%,rgba(43,26,16,0.97)_100%)]" aria-hidden="true" />
              {reciter.country && (
                <div className="absolute bottom-4 left-4 z-10 flex items-center gap-1 rounded-full border border-[#deab65]/25 dark:border-[var(--sk-accent-bright)]/25 bg-[#2b1a10]/45 dark:bg-[var(--sk-shade)]/45 px-1.5 py-0.5 text-[9px] font-bold leading-none text-[var(--sk-champagne)] shadow-[0_8px_20px_-8px_rgba(43,26,16,0.45),inset_0_1px_0_rgba(222,171,101,0.25)] backdrop-blur-md sm:bottom-6 sm:left-6 sm:px-2 sm:py-1 sm:text-[10px]" dir="rtl">
                  <span>{reciter.country}</span>
                  <span aria-hidden="true" className="text-[10px]">{reciter.countryFlag}</span>
                </div>
              )}
              <div className="relative z-10 flex h-full flex-col justify-end px-5 pb-7 pt-16 text-center sm:px-8 sm:pb-9">
                <div className="mx-auto flex max-w-3xl flex-col items-center">
                  <h1 className="text-2xl font-black leading-tight drop-shadow-[0_2px_12px_rgba(0,0,0,0.35)] sm:text-3xl dark:text-[#ffffff]">{reciter.name}</h1>
                  <p className="mt-3 max-w-2xl text-xs font-bold leading-6 text-[#fdfcfb]/75 dark:text-[#fdfcfb]/75 drop-shadow-[0_1px_8px_rgba(0,0,0,0.35)]">{reciter.bioShort ?? "تلاوة مرتلة من المصحف الشريف ضمن مكتبة التلاوات."}</p>
                </div>
              </div>
            </section>

            {/* Pure recitations intentionally expose one compact play action; no timer button. */}
            <div className="relative z-10 flex justify-center px-6 pb-8 pt-3">
              <button
                onClick={() => {
                  if (surahIds.length > 0) {
                    onPlaySurah(surahIds[0], surahIds);
                  }
                }}
                className="w-auto min-w-[112px] cut-crystal-capsule-gold px-5 py-2.5 text-[13px] font-black shadow-[0_8px_24px_rgba(184,138,79,0.25)] transition active:scale-[0.98]"
              >
                تشغيل
              </button>
            </div>
          </>
        ) : (
          <>
            {/* Existing general-reciter header remains unchanged outside Pure Recitations. */}
            <div className="relative z-10 flex items-center gap-4 px-6 pb-6">
              <div className="h-[72px] w-[72px] shrink-0 overflow-hidden rounded-[24px] border border-[var(--sk-accent-variant)] bg-gradient-to-br from-[var(--sk-accent-bright)] to-[var(--sk-accent)] text-[26px] font-bold text-[var(--sk-on-espresso)] shadow-[0_8px_24px_rgba(184,138,79,0.2)] flex items-center justify-center font-serif">
                {reciter.photoUrl || reciter.photo ? (
                  <img
                    src={reciter.photoUrl || reciter.photo}
                    alt={`صورة ${reciter.name}`}
                    width={72}
                    height={72}
                    loading="eager"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                ) : reciter.name.trim().charAt(0)}
              </div>
              <div className="flex-1 text-right">
                <h2 className="mb-1 text-[22px] font-bold leading-tight text-[var(--sk-label)]">{reciter.name}</h2>
                <p className="text-[13px] font-bold text-[var(--sk-label2)]">{moshaf.name.replace("مرتل", "").trim()} - مرتل</p>
              </div>
            </div>
            <div className="relative z-10 flex items-center gap-3 px-6 pb-8">
              <button
                onClick={() => {
                  if (surahIds.length > 0) {
                    onPlaySurah(surahIds[0], surahIds);
                  }
                }}
                className="flex-1 rounded-full bg-gradient-to-r from-[var(--sk-accent-bright)] to-[var(--sk-accent)] py-3.5 text-center text-[14px] font-bold text-[var(--sk-on-espresso)] shadow-[0_8px_24px_rgba(184,138,79,0.25)] transition-opacity hover:opacity-95 active:scale-[0.98]"
              >
                تشغيل الكل
              </button>
              <button
                onClick={onTriggerTimer}
                className="flex-1 cut-crystal-capsule flex items-center justify-center gap-2 rounded-full py-3.5 text-[14px] font-bold text-[var(--sk-accent)] shadow-sm transition-all active:scale-[0.98] cursor-pointer"
              >
                <Clock size={16} />
                <span>مع مؤقت</span>
              </button>
            </div>
          </>
        )}

        {/* Surahs List (Beautiful Cards) */}
        <div className="px-6 pb-36 relative z-0 space-y-3">
          {surahIds.map((surahId) => {
            const isCurrentPlaying = currentlyPlayingId === surahId;
            const isDownloaded = downloadedSurahs.includes(surahId);
            const isDownloading = downloadingSurahs.includes(surahId);
            const isBookmarked = bookmarkedSurahs.includes(surahId);

            return (
              <div
                key={surahId}
                onClick={() => onPlaySurah(surahId, surahIds)}
                className={`w-full h-[60px] md:h-[64px] rounded-full px-5 md:px-6 flex items-center justify-between group active:scale-[0.99] transition-all duration-200 cursor-pointer relative overflow-hidden ${
                  isCurrentPlaying
                    ? "bg-[#f5ebd6]/90 dark:bg-[var(--sk-tan)]/90 border border-[var(--sk-accent-variant)] shadow-md"
                    : "cut-crystal-panel hover:bg-[#f5ebd6]/30 dark:hover:bg-[var(--sk-tan)]/30 shadow-sm"
                }`}
              >
                {/* Right side: Equalizer / Star Ornament / Surah Name */}
                <div className="flex items-center gap-2 md:gap-2.5 min-w-0 relative z-10 flex-1">
                  <div className="relative w-[34px] h-[34px] flex items-center justify-center shrink-0">
                    {isCurrentPlaying ? (
                      <div className="w-full h-full rounded-full bg-[var(--sk-accent)] flex items-center justify-center shadow-sm">
                        <div
                          className="flex items-center gap-0.5 h-3.5 shrink-0"
                          dir="ltr"
                        >
                          <span
                            className={`w-0.5 bg-white dark:bg-[var(--sk-on-espresso)] rounded-full origin-bottom ${isPlaying ? "animate-[bounce_0.8s_infinite_100ms]" : "h-1"}`}
                            style={{ height: isPlaying ? "100%" : "3px" }}
                          />
                          <span
                            className={`w-0.5 bg-white dark:bg-[var(--sk-on-espresso)] rounded-full origin-bottom ${isPlaying ? "animate-[bounce_0.8s_infinite_300ms]" : "h-2"}`}
                            style={{ height: isPlaying ? "60%" : "8px" }}
                          />
                          <span
                            className={`w-0.5 bg-white dark:bg-[var(--sk-on-espresso)] rounded-full origin-bottom ${isPlaying ? "animate-[bounce_0.8s_infinite_500ms]" : "h-1.2"}`}
                            style={{ height: isPlaying ? "80%" : "5px" }}
                          />
                        </div>
                      </div>
                    ) : (
                      <svg
                        viewBox="0 0 24 24"
                        className="w-full h-full fill-none stroke-[var(--sk-accent)] transition-transform duration-500 group-hover:rotate-[45deg]"
                        strokeWidth="1.2"
                      >
                        {/* Outer 8-pointed star */}
                        <path d="M12 2 L15 5 L19 5 L19 9 L22 12 L19 15 L19 19 L15 19 L12 22 L9 19 L5 19 L5 15 L2 12 L5 9 L5 5 L9 5 Z" />
                        {/* Inner 8-pointed star */}
                        <path
                          d="M12 5 L14.1 7.1 L17 7.1 L17 10 L19.1 12 L17 14.1 L17 17 L14.1 17 L12 19.1 L9.9 17 L7 17 L7 14.1 L4.9 12 L7 9.9 L7 7.1 L9.9 7.1 Z"
                          strokeWidth="0.9"
                        />
                        {/* Inner circle */}
                        <circle cx="12" cy="12" r="3" strokeWidth="0.8" />
                        {/* Center solid dot */}
                        <circle
                          cx="12"
                          cy="12"
                          r="1"
                          className="fill-[var(--sk-accent)]"
                        />
                      </svg>
                    )}
                  </div>

                  <div className="flex flex-col text-right truncate">
                    <span
                      className={`font-display font-bold text-[18px] md:text-[20px] transition-colors leading-none pt-1 select-none whitespace-nowrap truncate ${
                        isCurrentPlaying
                          ? "text-[var(--sk-accent)]"
                          : "text-[var(--sk-label)] group-hover:text-[var(--sk-accent)]"
                      }`}
                    >
                      {vocalizedSurahNames[surahId] ||
                        `سُورَةُ ${surahNames[surahId]}`}
                    </span>
                    <span className="text-[8px] md:text-[8.5px] text-[var(--sk-label2)] font-bold mt-1 font-sans">
                      {isDownloaded
                        ? "متاحة بدون إنترنت"
                        : "تتطلب اتصال بالإنترنت"}
                    </span>
                  </div>
                </div>

                {/* Left side: Download and Bookmark icons */}
                <div
                  className="flex items-center gap-1.5 md:gap-2 relative z-10 shrink-0 ml-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onReadSurah) onReadSurah(surahId);
                    }}
                    className="w-8.5 h-8.5 flex items-center justify-center rounded-full text-[var(--sk-label)] bg-[#2b1a10]/5 dark:bg-[var(--sk-shade)]/5 hover:bg-[#2b1a10]/10 dark:hover:bg-[var(--sk-shade)]/10 active:scale-95 transition-all"
                    title="اقرأ وتدبر الآيات"
                  >
                    <BookOpen size={15} strokeWidth={2.2} />
                  </button>

                  <button
                    onClick={(e) => handleBookmarkToggle(surahId, e)}
                    className={`w-8.5 h-8.5 flex items-center justify-center rounded-full active:scale-95 transition-all ${
                      isBookmarked
                        ? "text-[var(--sk-accent)] bg-[#b88a4f]/10 dark:bg-[var(--sk-accent)]/10"
                        : "text-[var(--sk-label2)] hover:bg-[#b88a4f]/5 dark:hover:bg-[var(--sk-accent)]/5"
                    }`}
                  >
                    <Bookmark
                      size={15}
                      fill={isBookmarked ? "currentColor" : "none"}
                      strokeWidth={2.2}
                    />
                  </button>

                  <button
                    onClick={(e) => handleDownloadToggle(surahId, e)}
                    disabled={isDownloading}
                    className={`w-8.5 h-8.5 flex items-center justify-center rounded-full active:scale-95 transition-all ${
                      isDownloaded
                        ? "text-[var(--sk-accent)] bg-[#b88a4f]/10 dark:bg-[var(--sk-accent)]/10 hover:bg-[#b88a4f]/20 dark:hover:bg-[var(--sk-accent)]/20"
                        : isDownloading
                          ? "text-[var(--sk-accent)] bg-transparent"
                          : "text-[var(--sk-label2)] hover:bg-[#b88a4f]/5 dark:hover:bg-[var(--sk-accent)]/5"
                    }`}
                  >
                    {isDownloading ? (
                      <SakeenahLineSpinner size={16} color="var(--sk-accent)" label="جارٍ تنزيل السورة" />
                    ) : isDownloaded ? (
                      <Smartphone size={15} strokeWidth={2.2} />
                    ) : (
                      <Download size={15} strokeWidth={2.2} />
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Delete Confirmation Dialog */}
      <AnimatePresence>
        {surahToDelete !== null && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-6">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSurahToDelete(null)}
              className="absolute inset-0 bg-[#2b1a10]/40 dark:bg-[var(--sk-shade)]/40 backdrop-blur-sm"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ type: "spring", damping: 25, stiffness: 350 }}
              className="relative w-full max-w-[320px] cut-crystal-panel rounded-[32px] p-6 shadow-2xl text-center overflow-hidden"
            >
              <div className="w-14 h-14 bg-red-50 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4 border border-red-100">
                <Trash2 size={24} strokeWidth={1.5} />
              </div>

              <h3 className="text-[18px] font-bold text-[var(--sk-label)] mb-2">
                حذف التلاوة المحلية
              </h3>
              <p className="text-[13px] text-[var(--sk-label2)] font-medium leading-relaxed mb-6 px-2">
                سيتم حذف الملف من جهازك. ستحتاج إلى اتصال بالإنترنت للاستماع
                إليها مجدداً.
              </p>

              <div className="flex gap-2.5">
                <button
                  onClick={() => setSurahToDelete(null)}
                  className="flex-1 bg-[var(--sk-bg2)] hover:bg-[var(--sk-ring-track)] text-[var(--sk-label)] font-bold text-[14px] py-3 rounded-full transition-colors border border-[var(--sk-sep)]"
                >
                  إلغاء
                </button>
                <button
                  onClick={confirmDelete}
                  className="flex-1 bg-[#ef4444] hover:bg-[#dc2626] text-white font-bold text-[14px] py-3 rounded-full transition-colors shadow-sm"
                >
                  تأكيد الحذف
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
