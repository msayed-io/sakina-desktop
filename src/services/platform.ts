/** Desktop/browser platform adapters used by the shared React UI.
 * The desktop build is Tauri 2 + WebView2; these adapters keep optional
 * capabilities graceful without shipping desktop, Capacitor, or Cordova.
 */
export const Capacitor: any = {
  isNativePlatform: () => false,
  getPlatform: () => "desktop",
  isPluginAvailable: (_name: string) => false,
};

export const App: any = {
  addListener: async (_event: string, _handler: (...args: any[]) => void) => ({ remove: async () => undefined }),
  getLaunchUrl: async () => ({ url: undefined as string | undefined }),
};

export const Browser: any = {
  open: async ({ url }: { url: string }) => {
    if (typeof window !== "undefined") window.open(url, "_blank", "noopener,noreferrer");
  },
  close: async () => undefined,
};

export const Geolocation: any = {
  getCurrentPosition: (options?: PositionOptions) => new Promise<GeolocationPosition>((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("الموقع غير متاح على هذا الجهاز."));
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  }),
};

export const LocalNotifications: any = {
  checkPermissions: async () => ({ display: typeof Notification !== "undefined" ? Notification.permission : "denied" }),
  requestPermissions: async () => ({ display: typeof Notification !== "undefined" ? await Notification.requestPermission() : "denied" }),
  schedule: async ({ notifications = [] }: { notifications?: Array<{ title?: string; body?: string; schedule?: { at?: Date } }> }) => {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    for (const item of notifications) {
      const delay = Math.max(0, (item.schedule?.at?.getTime() ?? Date.now()) - Date.now());
      window.setTimeout(() => new Notification(item.title ?? "سَكِينَة", { body: item.body }), delay);
    }
  },
  getPending: async () => ({ notifications: [] }),
  cancel: async (_args: unknown) => undefined,
};

export const Directory: any = { Data: "data", Documents: "documents", Cache: "cache" } as const;
export const Filesystem: any = {
  readFile: async (_args: unknown) => ({ data: "" }),
  writeFile: async (_args: unknown) => undefined,
  deleteFile: async (_args: unknown) => undefined,
  getUri: async ({ path }: { path: string }) => ({ uri: path }),
  mkdir: async (_args: unknown) => undefined,
  appendFile: async (_args: unknown) => undefined,
  stat: async (_args: unknown) => ({ type: "file", size: 0 }),
};
export const FileTransfer: any = { downloadFile: async (_args: unknown) => undefined };
export const CapacitorZip: any = { unzip: async (_args: unknown) => undefined };
export const Share: any = {
  share: async ({ title, text, url, files }: any) => {
    if (navigator.share) await navigator.share({ title, text, url });
    else if (url && navigator.clipboard) await navigator.clipboard.writeText(url);
  },
};
export const registerPlugin = <T = Record<string, (...args: any[]) => Promise<any>>>(_name: string): T => ({} as T);
