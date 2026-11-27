import { lazy, StrictMode, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import SplashScreen from "./components/SplashScreen";
import WindowTitleBar from "./components/WindowTitleBar";
import { useDarkRims } from "./theme/useDarkRims";
import "./index.css";

// Start fetching the application bundle immediately, but do not make its
// synchronous module evaluation part of the first paint.
const appModulePromise = import("./App").then(async (module) => {
  try {
    await module.prepareScreens();
  } catch (error) {
    console.warn("Screen preparation failed; loading on demand:", error);
  }
  return module;
});
const App = lazy(() => appModulePromise);

const isTauriRuntime = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function startDesktopUpdater(): Promise<void> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
  try {
    const { check } = await import("@tauri-apps/plugin-updater");
    const update = await check();
    if (!update) return;
    await update.downloadAndInstall();
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  } catch (error) {
    console.warn("Desktop updater check failed:", error);
  }
}

const isPublicShare = /^\/shared\/chat\/[A-Za-z0-9_-]{32,96}\/?$/.test(window.location.pathname);

function Boot() {
  const [isAppReady, setIsAppReady] = useState(false);
  const [isSplashComplete, setIsSplashComplete] = useState(false);
  useDarkRims();

  /* عَلَم سطح المكتب يجب أن يسكن <html> لا حاوية React وحدها: النوافذ
     المعلّقة (createPortal) تُركَّب في body خارج تلك الحاوية، فكانت كل قواعد
     التخطيط المكتبية (صفوف الكبسولات ومواضعها) لا تصل إليها — ومنها زر الرجوع
     في صفحة تنزيل المصحف الذي كان يقع تحت كبسولة أزرار النافذة. */
  useEffect(() => {
    if (!isTauriRuntime) return;
    document.documentElement.setAttribute("data-sakina-desktop-runtime", "true");
  }, []);

  useEffect(() => {
    let mounted = true;
    void appModulePromise.then(() => {
      if (mounted) setIsAppReady(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <div
      dir="rtl"
      data-sakina-desktop-runtime={isTauriRuntime ? "true" : undefined}
      className="min-h-[100dvh] w-full bg-[var(--sk-bg)] text-[var(--sk-label)]"
    >
      {isAppReady && (
        <Suspense fallback={<div className="min-h-[100dvh] w-full bg-[var(--sk-bg)]" />}>
          <App />
        </Suspense>
      )}

      {!isPublicShare && !isSplashComplete && (
        <SplashScreen canComplete={isAppReady} onComplete={() => setIsSplashComplete(true)} />
      )}

      {/* Desktop window controls live at the app level so they exist on the
          splash, on the auth screen and on the public share page too. */}
      <WindowTitleBar />
    </div>
  );
}

void startDesktopUpdater();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Boot />
  </StrictMode>,
);
