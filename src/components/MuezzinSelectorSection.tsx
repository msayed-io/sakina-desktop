/**
 * MuezzinSelectorSection — Sakineh-2.0.0 visual design with a4b380c real data/cache/download logic.
 */
import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Search,
  Play,
  Pause,
  Download,
  Check,
  Trash2,
  X,
} from "lucide-react";
import { Capacitor } from "@/services/platform";
import { Filesystem, Directory } from "@/services/platform";
import { FileTransfer } from "@/services/platform";
import type { MuezzinTrack, PrayerSettingsId } from "@/types/prayer-settings";
import SakeenahLineSpinner from "@/components/SakeenahLineSpinner";
import { MUEZZIN_LIST } from "@/types/prayer-settings";

interface MuezzinSelectorSectionProps {
  prayerKey: PrayerSettingsId;
  selectedMuezzinId?: string;
  onSelect: (muezzin: MuezzinTrack) => void;
}

const MUEZZIN_CACHE_NAME = "sakeenah-azan-cache-v2";

function muezzinCacheKey(fileName: string): string {
  return new URL(`/__sakeenah_muezzin__/${encodeURIComponent(fileName)}`, window.location.origin).toString();
}

async function isMuezzinCached(fileName: string): Promise<boolean> {
  if (false) {
    try {
      await Filesystem.stat({ path: `muezzins/${fileName}`, directory: Directory.Data });
      return true;
    } catch {
      return false;
    }
  }

  try {
    const cache = await caches.open(MUEZZIN_CACHE_NAME);
    const response = await cache.match(muezzinCacheKey(fileName));
    return !!response;
  } catch {
    return false;
  }
}

async function getMuezzinPlaybackUrl(track: MuezzinTrack, isDownloaded: boolean): Promise<string> {
  if (!isDownloaded) return track.url;

  if (false) {
    try {
      const result = await Filesystem.getUri({
        path: `muezzins/${track.fileName}`,
        directory: Directory.Data,
      });
      return Capacitor.convertFileSrc(result.uri);
    } catch {
      return track.url;
    }
  }

  try {
    const cache = await caches.open(MUEZZIN_CACHE_NAME);
    const response = await cache.match(muezzinCacheKey(track.fileName));
    if (!response) return track.url;
    const blob = await response.blob();
    return URL.createObjectURL(blob);
  } catch {
    return track.url;
  }
}

async function downloadMuezzinAudio(track: MuezzinTrack): Promise<void> {
  if (false) {
    try {
      await Filesystem.mkdir({ path: "muezzins", directory: Directory.Data, recursive: true });
    } catch {
      // Directory already exists.
    }

    const destination = await Filesystem.getUri({
      path: `muezzins/${track.fileName}`,
      directory: Directory.Data,
    });
    try {
      await FileTransfer.downloadFile({
        url: track.url,
        path: destination.uri,
      });
      const saved = await Filesystem.stat({
        path: `muezzins/${track.fileName}`,
        directory: Directory.Data,
      });
      if (!saved.size || saved.size < 1024) {
        throw new Error("تم تنزيل ملف مؤذن فارغ أو غير مكتمل");
      }
    } catch (error) {
      try {
        await Filesystem.deleteFile({ path: `muezzins/${track.fileName}`, directory: Directory.Data });
      } catch {
        // Ignore cleanup failure and preserve the original download error.
      }
      throw error;
    }
    return;
  }

    const cache = await caches.open(MUEZZIN_CACHE_NAME);
    const response = await fetch(track.url, { mode: "cors", cache: "no-store" });
    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (!response.ok || !contentType.includes("audio/")) {
      throw new Error(`مصدر صوت المؤذن غير صالح (${response.status || "unknown"})`);
    }
    await cache.put(muezzinCacheKey(track.fileName), response.clone());
}

async function deleteMuezzinAudio(track: MuezzinTrack): Promise<void> {
  if (false) {
    try {
      await Filesystem.deleteFile({ path: `muezzins/${track.fileName}`, directory: Directory.Data });
    } catch {
      // File may already be absent.
    }
    return;
  }

  try {
    const cache = await caches.open(MUEZZIN_CACHE_NAME);
    await cache.delete(muezzinCacheKey(track.fileName));
  } catch {
    // Cache may be unavailable.
  }
}

export const MuezzinSelectorSection = React.memo(function MuezzinSelectorSection({
  prayerKey,
  selectedMuezzinId,
  onSelect,
}: MuezzinSelectorSectionProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [downloadedIds, setDownloadedIds] = useState<Record<string, boolean>>({});
  const [downloadingIds, setDownloadingIds] = useState<Record<string, boolean>>({});
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function checkCache() {
      const next: Record<string, boolean> = {};
      for (const track of MUEZZIN_LIST) {
        next[track.id] = await isMuezzinCached(track.fileName);
      }
      if (!cancelled) setDownloadedIds(next);
    }
    checkCache();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  const handlePlayPreview = useCallback(
    async (track: MuezzinTrack) => {
      try {
        if (playingId === track.id) {
          audioRef.current?.pause();
          setPlayingId(null);
          return;
        }

        if (audioRef.current) {
          audioRef.current.pause();
          audioRef.current = null;
        }
        if (objectUrlRef.current) {
          URL.revokeObjectURL(objectUrlRef.current);
          objectUrlRef.current = null;
        }

        const isDownloaded = !!downloadedIds[track.id];
        const audioUrl = await getMuezzinPlaybackUrl(track, isDownloaded);
        if (audioUrl.startsWith("blob:")) objectUrlRef.current = audioUrl;

        const audio = new Audio(audioUrl);
        audioRef.current = audio;
        audio.onended = () => setPlayingId(null);
        audio.onerror = () => setPlayingId(null);

        await audio.play();
        setPlayingId(track.id);

        // Save the selection via PrayerAlarmService when playing
        const isNative = Capacitor.isNativePlatform();
        if (isNative && isDownloaded) {
          const { PrayerAlarmService } = await import("@/services/PrayerAlarmService");
          await PrayerAlarmService.saveSelectedMuezzin(prayerKey, track.id, track.fileName);
        }
      } catch (err) {
        console.warn("Error in playing preview:", err);
        setPlayingId(null);
      }
    },
    [playingId, downloadedIds, prayerKey],
  );

  const handleDownload = useCallback(async (track: MuezzinTrack, e: React.MouseEvent) => {
    e.stopPropagation();
    if (downloadingIds[track.id] || downloadedIds[track.id]) return;

    setDownloadingIds((prev) => ({ ...prev, [track.id]: true }));
    try {
      // Download the file using native Filesystem plugin
      await downloadMuezzinAudio(track);

      // Save the selection via PrayerAlarmService
      const isNative = Capacitor.isNativePlatform();
      if (isNative) {
        const { PrayerAlarmService } = await import("@/services/PrayerAlarmService");
        await PrayerAlarmService.saveSelectedMuezzin(prayerKey, track.id, track.fileName);
      }

      setDownloadedIds((prev) => ({ ...prev, [track.id]: true }));
    } catch (err) {
      console.warn("Download failed:", err);
    } finally {
      setDownloadingIds((prev) => ({ ...prev, [track.id]: false }));
    }
  }, [downloadedIds, downloadingIds, prayerKey]);

  const handleDelete = useCallback(async (track: MuezzinTrack, e: React.MouseEvent) => {
    e.stopPropagation();
    const confirmed = window.confirm(`هل تريد حذف ملف الأذان لـ ${track.name}؟`);
    if (!confirmed) return;

    try {
      // Delete using native method
      const isNative = Capacitor.isNativePlatform();
      if (isNative) {
        const { PrayerAlarmService } = await import("@/services/PrayerAlarmService");
        await PrayerAlarmService.deleteMuezzin(track.fileName);
      } else {
        await deleteMuezzinAudio(track);
      }

      setDownloadedIds((prev) => ({ ...prev, [track.id]: false }));
    } catch (err) {
      console.warn("Delete failed:", err);
    }
  }, []);

  const filteredMuezzins = MUEZZIN_LIST.filter((m) =>
    m.name.toLowerCase().includes(searchQuery.trim().toLowerCase()),
  );

  return (
    <div className="space-y-4 transition-all duration-300 w-full pt-1">
      {/* Outer Section Title */}
      <div className="flex items-center justify-between px-2">
        <h4 className="text-[13px] font-bold text-[var(--sk-label2)] tracking-wide">
          صوت المؤذن
        </h4>
        <span className="text-[10.5px] font-bold text-[var(--sk-accent)] bg-[#b88a4f]/10 dark:bg-[var(--sk-accent)]/10 px-2.5 py-0.5 rounded-full">
          {MUEZZIN_LIST.length} مؤذن
        </span>
      </div>

      {/* Elegant Capsule Search Input matching Sakineh-2.0.0 */}
      <div className="relative flex items-center bg-[#fdfcfb]/95 dark:bg-[var(--sk-bg3)]/95 backdrop-blur-xl border border-[#e6dccf]/70 dark:border-[var(--sk-sep)]/70 rounded-[20px] h-12.5 shadow-[0_4px_20px_rgba(43,26,16,0.03)] px-3.5 w-full">
        <Search className="text-[var(--sk-accent)] ml-2.5 shrink-0" size={18} />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="البحث عن مؤذن..."
          className="flex-1 h-full bg-transparent border-none outline-none text-[14px] font-sans font-bold text-[var(--sk-label)] placeholder:text-[#7f6a55]/65 dark:placeholder:text-[var(--sk-label2)]/65 pt-0.5 text-right"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            className="text-[#7f6a55]/60 dark:text-[var(--sk-label2)]/60 hover:text-[var(--sk-label)] transition-colors p-1"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {/* Muezzin List of Independent Capsule Cards */}
      <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1 pb-1 hide-scrollbar">
        {filteredMuezzins.length === 0 ? (
          <p className="text-center text-[12px] font-bold text-[#7f6a55]/60 dark:text-[var(--sk-label2)]/60 py-4">
            لا يوجد نتائج تطابق بحثك
          </p>
        ) : (
          filteredMuezzins.map((track) => {
            const isSelected = selectedMuezzinId === track.id;
            const isDownloaded = !!downloadedIds[track.id];
            const isDownloading = !!downloadingIds[track.id];
            const isPlaying = playingId === track.id;

            return (
              <div
                key={track.id}
                onClick={() => {
                  onSelect(track);
                  if (Capacitor.isNativePlatform() && downloadedIds[track.id]) {
                    void import("@/services/PrayerAlarmService").then(({ PrayerAlarmService }) =>
                      PrayerAlarmService.saveSelectedMuezzin(prayerKey, track.id, track.fileName),
                    );
                  }
                }}
                className={`w-full flex items-center justify-between p-4 rounded-[22px] border backdrop-blur-md transition-all duration-200 cursor-pointer active:scale-[0.99] ${
                  isSelected
                    ? "bg-[#b88a4f]/10 dark:bg-[var(--sk-accent)]/10 border-[var(--sk-accent)] shadow-[0_4px_16px_rgba(184,138,79,0.08)]"
                    : "bg-white/70 hover:bg-white border-white hover:border-[#b88a4f]/30 dark:hover:border-[var(--sk-accent)]/30 shadow-[0_2px_12px_rgba(43,26,16,0.02)]"
                }`}
              >
                {/* Right: Muezzin Name & active golden radio checkmark */}
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-4.5 h-4.5 rounded-full border flex items-center justify-center transition-all ${
                      isSelected
                        ? "border-[var(--sk-accent)] bg-[var(--sk-accent)]"
                        : "border-[var(--sk-sep)] bg-white dark:bg-[var(--sk-bg3)]"
                    }`}
                  >
                    {isSelected && (
                      <Check size={10} className="text-[var(--sk-on-espresso)] stroke-[3px]" />
                    )}
                  </div>
                  <span
                    className={`text-[13.5px] font-bold text-right transition-colors ${
                      isSelected ? "text-[var(--sk-accent)]" : "text-[var(--sk-label)]"
                    }`}
                  >
                    {track.name}
                  </span>
                </div>

                {/* Left: Actions (Preview & Download/Delete) */}
                <div
                  className="flex items-center gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => handlePlayPreview(track)}
                    className={`w-8.5 h-8.5 rounded-full flex items-center justify-center transition-all border ${
                      isPlaying
                        ? "bg-[var(--sk-accent)] text-[var(--sk-on-espresso)] border-[var(--sk-accent)]"
                        : "bg-white dark:bg-[var(--sk-bg3)] text-[var(--sk-label)] border-[var(--sk-sep)] hover:bg-[var(--sk-bg2)]"
                    }`}
                    title={isPlaying ? "إيقاف الاستماع" : "استماع تجريبي"}
                  >
                    {isPlaying ? (
                      <Pause size={13} className="fill-current" />
                    ) : (
                      <Play size={13} className="fill-current mr-[-1px]" />
                    )}
                  </button>

                  {isDownloading ? (
                    <div className="w-8.5 h-8.5 rounded-full bg-[var(--sk-bg2)] flex items-center justify-center text-[var(--sk-accent)] border border-[var(--sk-sep)]">
                      <SakeenahLineSpinner size={16} color="var(--sk-accent)" label="جارٍ تنزيل المؤذن" />
                    </div>
                  ) : isDownloaded ? (
                    <button
                      type="button"
                      onClick={(e) => handleDelete(track, e)}
                      className="w-8.5 h-8.5 rounded-full bg-[var(--sk-bg2)] hover:bg-rose-50 text-rose-500 hover:text-rose-600 flex items-center justify-center border border-[var(--sk-sep)] transition-colors"
                      title="حذف الملف المحفوظ"
                    >
                      <Trash2 size={13} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => handleDownload(track, e)}
                      className="w-8.5 h-8.5 rounded-full bg-white dark:bg-[var(--sk-bg3)] hover:bg-[var(--sk-bg2)] text-[var(--sk-label2)] flex items-center justify-center border border-[var(--sk-sep)] transition-colors"
                      title="حفظ للاستخدام دون إنترنت"
                    >
                      <Download size={13} />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
});
