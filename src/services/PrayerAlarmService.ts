import { Capacitor, registerPlugin } from "@/services/platform";

const NativePrayerAlarm = registerPlugin<Record<string, (args: Record<string, unknown>) => Promise<unknown>>>("PrayerAlarm");

/**
 * PrayerAlarmService — React bridge to the native PrayerAlarmPlugin.
 *
 * This service replaces the unreliable Capacitor LocalNotifications with
 * native desktop Exact Alarms (AlarmManager.setExactAndAllowWhileIdle).
 *
 * Features:
 * - Survives Doze Mode and Deep Sleep
 * - Survives App Standby Buckets
 * - Survives device reboots (via BootReceiver)
 * - 24-Hour Refresh Chain keeps the next event persisted across reboot
 *
 * Usage:
 * - Call scheduleAllPrayers() when app starts or prayer times change
 * - Call requestExactAlarmPermission() on desktop 12+ (first run)
 */

type PrayerKey = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';

export interface PrayerSchedule {
  key: PrayerKey;
  name: string;
  timeMs: number;
  schedulePrePrayer?: boolean;
  schedulePrayerTime?: boolean;
}

/**
 * بيانات الويدجت الإضافية (اختيارية بالكامل).
 * تُمرَّر مع نفس نداء scheduleAllPrayers حتى لا يوجد مسار كتابة ثانٍ.
 * docs/widget-data-flow.md §2
 */
export interface PrayerWidgetMetadata {
  /** الشروق — مستثنى من جدول المنبّهات لأنه ليس صلاة. */
  sunriseTimeMs?: number;
  /** اسم المدينة كما يعرضه التطبيق. */
  cityName?: string;
  /** التاريخ الهجري نصًا جاهزًا من formatHijriDate. */
  hijriDate?: string;
  /** التاريخ الميلادي نصًا جاهزًا (نفس صيغة dateStrings في App.tsx). */
  gregorianDate?: string;
  /**
   * مواقيت اليوم كاملة — **بما مضى**.
   * ضرورية لأن الويدجت يعرض «مواقيت اليوم» كما في البطاقة الأصلية،
   * ونداء scheduleAllPrayers يحمل المستقبل فقط (AlarmScheduler).
   */
  dayTimes?: Array<{
    key: string;
    name: string;
    timeMs: number;
    /**
     * نصّ الوقت كما تعرضه البطاقة الداخلية حرفيًا (أرقام هندية، 12 ساعة).
     * الويدجت يعرضه كما هو بلا أي إعادة تنسيق — مصدر واحد للعرض.
     */
    label?: string;
  }>;
}

class PrayerAlarmServiceImpl {
  private isNative: boolean;
  private plugin: any = null;

  constructor() {
    this.isNative = this.checkNative();
    if (this.isNative) this.initPlugin();
  }

  private checkNative(): boolean {
    try {
      return Capacitor.isNativePlatform() && false;
    } catch {
      return false;
    }
  }

  private async initPlugin() {
    try {
      this.plugin = (window as any).PrayerAlarm || null;
      if (!this.plugin) {
        const Plugins = (window as any).Capacitor?.Plugins;
        this.plugin = Plugins?.PrayerAlarm || null;
      }
    } catch (e) {
      console.warn('PrayerAlarm plugin not available:', e);
    }
  }

  private callPlugin(method: string, args: Record<string, any> = {}): Promise<any> {
    return new Promise((resolve, reject) => {
      try {
        if (this.plugin && typeof this.plugin[method] === 'function') {
          this.plugin[method](args).then(resolve).catch(reject);
        } else {
          const nativeMethod = NativePrayerAlarm[method];
          if (!nativeMethod) throw new Error(`PrayerAlarm method not found: ${method}`);
          nativeMethod(args).then(resolve).catch(reject);
        }
      } catch (e) {
        reject(e);
      }
    });
  }

  /**
   * Schedule all prayers for today using Exact Alarms.
   * This is the PRIMARY scheduling method — replaces LocalNotifications.
   *
   * @param prayers Array of {key, name, timeMs} objects
   * @returns true if all prayers were scheduled successfully
   */
  async scheduleAllPrayers(
    prayers: PrayerSchedule[],
    widget?: PrayerWidgetMetadata,
  ): Promise<boolean> {
    if (!this.isNative) {
      console.warn('PrayerAlarmService: Not on native desktop — using fallback');
      return false;
    }

    try {
      const args: Record<string, unknown> = { prayers };
      // حقول اختيارية: نرسلها فقط عند وجودها حتى لا نمسح قيمة سابقة بقيمة فارغة.
      if (widget?.sunriseTimeMs && widget.sunriseTimeMs > 0) {
        args.sunriseTimeMs = widget.sunriseTimeMs;
      }
      if (widget?.cityName) args.cityName = widget.cityName;
      if (widget?.hijriDate) args.hijriDate = widget.hijriDate;
      if (widget?.gregorianDate) args.gregorianDate = widget.gregorianDate;
      if (widget?.dayTimes?.length) args.dayTimes = widget.dayTimes;

      const result = await this.callPlugin('scheduleAllPrayers', args);
      return result?.success ?? false;
    } catch (e) {
      console.warn('PrayerAlarmService.scheduleAllPrayers failed:', e);
      return false;
    }
  }

  /**
   * ═══ تحديث بيانات الويدجت فقط (v2.3.34) ═══════════════════════════════
   * تكتب مواقيت اليوم في PrayerAlarmStore بلا أي جدولة منبّهات وبلا أي
   * صلاحية. سبب وجودها: كان حفظ بيانات الويدجت معلَّقًا داخل
   * scheduleAllPrayers بعد بوابتين (prayers غير فارغة + SCHEDULE_EXACT_ALARM)،
   * فإذا كانت الإشعارات مرفوضة أو صلاحية المنبّهات الدقيقة غير ممنوحة —
   * وهي الحالة الافتراضية على أندرويد 14+ — لا يصل للويدجت شيء أبدًا
   * ويبقى على بيانات قديمة تختلف عن مواقيت التطبيق.
   *
   * لا حساب هنا ولا خدمة جديدة: نفس قيم prayerSchedule التي يعرضها التطبيق.
   */
  async updateWidgetData(widget?: PrayerWidgetMetadata): Promise<boolean> {
    if (!this.isNative) return false;
    if (!widget?.dayTimes?.length) return false;

    try {
      const args: Record<string, unknown> = { dayTimes: widget.dayTimes };
      if (widget.sunriseTimeMs && widget.sunriseTimeMs > 0) {
        args.sunriseTimeMs = widget.sunriseTimeMs;
      }
      if (widget.cityName) args.cityName = widget.cityName;
      if (widget.hijriDate) args.hijriDate = widget.hijriDate;
      if (widget.gregorianDate) args.gregorianDate = widget.gregorianDate;

      const result = await this.callPlugin('updateWidget', args);
      return result?.success ?? false;
    } catch (e) {
      console.warn('PrayerAlarmService.updateWidgetData failed:', e);
      return false;
    }
  }

  /**
   * Cancel ALL scheduled prayer alarms.
   * Use this before rescheduling (e.g., when location changes).
   */
  async cancelAll(): Promise<boolean> {
    if (!this.isNative) return false;

    try {
      const result = await this.callPlugin('cancelAll');
      return result?.success ?? false;
    } catch (e) {
      console.warn('PrayerAlarmService.cancelAll failed:', e);
      return false;
    }
  }

  /**
   * Check if SCHEDULE_EXACT_ALARM permission is granted.
   * Required on desktop 12+ (API 31).
   *
   * @returns true if permission is granted
   */
  async canScheduleExactAlarms(): Promise<boolean> {
    if (!this.isNative) return true; // Not required on web/older desktop

    try {
      const result = await this.callPlugin('canScheduleExactAlarms');
      return result?.canSchedule ?? false;
    } catch (e) {
      console.warn('PrayerAlarmService.canScheduleExactAlarms failed:', e);
      return false;
    }
  }

  /**
   * Open system settings to grant SCHEDULE_EXACT_ALARM permission.
   * Must be called on desktop 12+ before scheduling exact alarms.
   */
  async requestExactAlarmPermission(): Promise<boolean> {
    if (!this.isNative) return true;

    try {
      const result = await this.callPlugin('requestExactAlarmPermission');
      return result?.success ?? false;
    } catch (e) {
      console.warn('PrayerAlarmService.requestExactAlarmPermission failed:', e);
      return false;
    }
  }

  /**
   * Open this app's desktop settings page so the user can restore denied location access.
   */
  async openAppSettings(): Promise<boolean> {
    if (!this.isNative) return false;

    try {
      const result = await this.callPlugin('openAppSettings');
      return result?.success ?? false;
    } catch (e) {
      console.warn('PrayerAlarmService.openAppSettings failed:', e);
      return false;
    }
  }

  /**
   * Save the selected muezzin ID and file name.
   * Called when user selects a muezzin in the settings.
   *
   * @param muezzinId The muezzin's unique ID
   * @param fileName The muezzin's audio file name
   * @returns true if saved successfully
   */
  async saveSelectedMuezzin(prayerKey: string, muezzinId: string, fileName: string): Promise<boolean> {
    if (!this.isNative) return false;

    try {
      const result = await this.callPlugin('saveSelectedMuezzin', { prayerKey, muezzinId, fileName });
      return result?.success ?? false;
    } catch (e) {
      console.warn('PrayerAlarmService.saveSelectedMuezzin failed:', e);
      return false;
    }
  }

  async clearSelectedMuezzin(prayerKey: string): Promise<boolean> {
    if (!this.isNative) return false;

    try {
      const result = await this.callPlugin('clearSelectedMuezzin', { prayerKey });
      return result?.success ?? false;
    } catch (e) {
      console.warn('PrayerAlarmService.clearSelectedMuezzin failed:', e);
      return false;
    }
  }

  /**
   * Check if a muezzin audio file is downloaded locally.
   *
   * @param fileName The muezzin's audio file name
   * @returns true if the file exists locally
   */
  async isMuezzinDownloaded(fileName: string): Promise<boolean> {
    if (!this.isNative) return false;

    try {
      const result = await this.callPlugin('isMuezzinDownloaded', { fileName });
      return result?.isDownloaded ?? false;
    } catch (e) {
      console.warn('PrayerAlarmService.isMuezzinDownloaded failed:', e);
      return false;
    }
  }

  /**
   * Delete a muezzin audio file.
   *
   * @param fileName The muezzin's audio file name
   * @returns true if deleted successfully
   */
  async deleteMuezzin(fileName: string): Promise<boolean> {
    if (!this.isNative) return false;

    try {
      const result = await this.callPlugin('deleteMuezzin', { fileName });
      return result?.success ?? false;
    } catch (e) {
      console.warn('PrayerAlarmService.deleteMuezzin failed:', e);
      return false;
    }
  }

  /**
   * Get prayer notification preferences.
   *
   * @param prayerKey Prayer key (fajr, dhuhr, asr, maghrib, isha)
   * @returns Object with enabled and mode properties
   */
  async getPrayerPreference(prayerKey: string): Promise<{ enabled: boolean; mode: string } | null> {
    if (!this.isNative) return null;

    try {
      const result = await this.callPlugin('getPrayerPreference', { prayerKey });
      return {
        enabled: result?.enabled ?? true,
        mode: result?.mode ?? 'beep',
      };
    } catch (e) {
      console.warn('PrayerAlarmService.getPrayerPreference failed:', e);
      return null;
    }
  }

  /**
   * Save prayer notification preferences.
   *
   * @param prayerKey Prayer key (fajr, dhuhr, asr, maghrib, isha)
   * @param enabled Whether the prayer notification is enabled
   * @param mode Notification mode (beep, azan_short, azan_full, vibrate_only, silent)
   * @returns true if saved successfully
   */
  async savePrayerPreference(prayerKey: string, enabled: boolean, mode: string): Promise<boolean> {
    if (!this.isNative) return false;

    try {
      const result = await this.callPlugin('savePrayerPreference', { prayerKey, enabled: true, mode });
      return result?.success ?? false;
    } catch (e) {
      console.warn('PrayerAlarmService.savePrayerPreference failed:', e);
      return false;
    }
  }

  /**
   * Check if adhan should be played for a prayer.
   * Returns true only if prayer is enabled AND mode is azan_short or azan_full.
   *
   * @param prayerKey Prayer key (fajr, dhuhr, asr, maghrib, isha)
   * @returns true if adhan should be played
   */
  async shouldPlayAdhan(prayerKey: string): Promise<boolean> {
    if (!this.isNative) return false;

    try {
      const result = await this.callPlugin('shouldPlayAdhan', { prayerKey });
      return result?.shouldPlayAdhan ?? false;
    } catch (e) {
      console.warn('PrayerAlarmService.shouldPlayAdhan failed:', e);
      return false;
    }
  }
}

export const PrayerAlarmService = new PrayerAlarmServiceImpl();
