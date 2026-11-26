import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./WindowTitleBar.css";

/**
 * Desktop window chrome — window buttons only.
 *
 * This component renders exactly two nodes, both portaled to <body>:
 *   1. a transparent drag strip that spans the top row band, and
 *   2. the original window-controls capsule (minimize / maximize / close).
 *
 * It deliberately owns NO page title, NO page action, NO back button and NO
 * per-page text. Every top-row capsule belongs to the page that already owned
 * it; the page capsules sit on the same single row because
 * `.desktop-capsule-rail` starts after the measured width of this capsule
 * (`--desktop-controls-width`).
 */
export default function WindowTitleBar() {
  const [currentWindow] = useState(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return null;
    return getCurrentWindow();
  });
  const [isMaximized, setIsMaximized] = useState(false);
  const [isFocused, setIsFocused] = useState(true);
  const controlsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!currentWindow) return;

    let disposed = false;
    let unlistenResized: (() => void) | undefined;
    let unlistenFocus: (() => void) | undefined;

    const syncMaximized = () => {
      void currentWindow.isMaximized()
        .then((maximized) => {
          if (!disposed) setIsMaximized(maximized);
        })
        .catch(() => undefined);
    };

    setIsFocused(document.hasFocus());
    syncMaximized();

    void currentWindow.onResized(syncMaximized).then((unlisten) => {
      if (disposed) unlisten();
      else unlistenResized = unlisten;
    }).catch(() => undefined);

    void currentWindow.onFocusChanged(({ payload }) => {
      if (!disposed) setIsFocused(payload);
    }).then((unlisten) => {
      if (disposed) unlisten();
      else unlistenFocus = unlisten;
    }).catch(() => undefined);

    return () => {
      disposed = true;
      unlistenResized?.();
      unlistenFocus?.();
    };
  }, [currentWindow]);

  /* Publish the measured capsule width so the page capsule row can start
     immediately after it — one row, one vertical line, one gap variable. */
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const root = document.documentElement;
    const measure = () => {
      root.style.setProperty("--desktop-controls-width", `${Math.round(controls.offsetWidth)}px`);
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      return () => root.style.removeProperty("--desktop-controls-width");
    }
    const observer = new ResizeObserver(measure);
    observer.observe(controls);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--desktop-controls-width");
    };
  }, []);

  if (!currentWindow) return null;

  return createPortal(
    <>
      <header className="sakina-window-titlebar" data-tauri-drag-region="" aria-hidden="true" />

      <div
        ref={controlsRef}
        className={`sakina-window-titlebar__controls sk-rim${isFocused ? "" : " sakina-window-titlebar__controls--unfocused"}`}
        role="group"
        aria-label="أزرار النافذة"
      >
        <button className="sakina-window-titlebar__button" type="button" aria-label="تصغير" title="تصغير" onClick={() => { void currentWindow.minimize(); }}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8h8" /></svg>
        </button>
        <button className="sakina-window-titlebar__button" type="button" aria-label={isMaximized ? "استعادة" : "تكبير"} title={isMaximized ? "استعادة" : "تكبير"} onClick={() => { void currentWindow.toggleMaximize(); }}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            {isMaximized ? <><path d="M6.2 4h4.1A1.7 1.7 0 0 1 12 5.7v4.1" /><rect x="4" y="6.2" width="6" height="6" rx="1.8" /></> : <rect x="4" y="4" width="8" height="8" rx="2.2" />}
          </svg>
        </button>
        <button className="sakina-window-titlebar__button sakina-window-titlebar__button--close" type="button" aria-label="إغلاق" title="إغلاق" onClick={() => { void currentWindow.close(); }}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg>
        </button>
      </div>
    </>,
    document.body,
  );
}
