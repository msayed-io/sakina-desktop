import { createPortal } from "react-dom";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./WindowTitleBar.css";

type WindowTitleBarProps = {
  title: string;
  actions?: ReactNode;
};

function getActiveScrollContainer(): HTMLElement | Document {
  const marked = document.querySelector<HTMLElement>("[data-scroll-container][data-scroll-active=\"true\"]");
  if (marked && marked.scrollHeight > marked.clientHeight) return marked;
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

export default function WindowTitleBar({ title, actions }: WindowTitleBarProps) {
  const [currentWindow] = useState(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return null;
    return getCurrentWindow();
  });
  const [isMaximized, setIsMaximized] = useState(false);
  const [isFocused, setIsFocused] = useState(true);
  const [isImmersiveScreen, setIsImmersiveScreen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [isTitleChanging, setIsTitleChanging] = useState(false);
  const hasMountedTitle = useRef(false);
  const controlsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!hasMountedTitle.current) {
      hasMountedTitle.current = true;
      return;
    }
    setIsTitleChanging(true);
    const timer = window.setTimeout(() => setIsTitleChanging(false), 280);
    return () => window.clearTimeout(timer);
  }, [title]);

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

  useEffect(() => {
    const syncImmersiveState = () => {
      setIsImmersiveScreen(Boolean(document.querySelector("[data-sakina-immersive-screen]")));
    };

    syncImmersiveState();
    const observer = new MutationObserver(syncImmersiveState);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || typeof ResizeObserver === "undefined") return;

    const measure = () => {
      controls.style.setProperty("--gw", `${controls.offsetWidth}px`);
      controls.style.setProperty("--gh", `${controls.offsetHeight}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(controls);

    return () => {
      observer.disconnect();
      controls.style.removeProperty("--gw");
      controls.style.removeProperty("--gh");
    };
  }, []);

  useEffect(() => {
    let scroller: HTMLElement | Document | null = null;

    const readScroll = () => {
      if (!scroller) return;
      const element = (scroller === document ? document.scrollingElement : scroller) as HTMLElement | null;
      if (!element) return;
      const top = element.scrollTop;
      const range = Math.max(0, element.scrollHeight - element.clientHeight);
      const threshold = Math.max(2, range * 0.015);
      setIsScrolled((previous) => previous ? top >= threshold * 0.4 : top >= threshold);
    };

    const bind = () => {
      if (scroller) scroller.removeEventListener("scroll", readScroll);
      scroller = getActiveScrollContainer();
      scroller.addEventListener("scroll", readScroll, { passive: true });
      readScroll();
    };

    bind();
    const observer = new MutationObserver(bind);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-scroll-active"] });
    window.addEventListener("resize", bind, { passive: true });
    return () => {
      if (scroller) scroller.removeEventListener("scroll", readScroll);
      observer.disconnect();
      window.removeEventListener("resize", bind);
      setIsScrolled(false);
    };
  }, [title, actions]);

  if (!currentWindow || isImmersiveScreen) return null;

  return createPortal(
    <header
      className={`sakina-window-titlebar${isFocused ? " sakina-window-titlebar--focused" : ""}${isScrolled ? " sakina-window-titlebar--scrolled" : ""}`}
      data-tauri-drag-region=""
      aria-label="سَكِينَة"
    >
      <div className="sakina-window-titlebar__leading" data-tauri-drag-region="">
        <div
          ref={controlsRef}
          className="sakina-window-titlebar__controls sk-rim"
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
        <div className="sakina-window-titlebar__actions" role="group" aria-label="إجراءات الصفحة">
          {actions}
        </div>
      </div>

      <div className="sakina-window-titlebar__spacer" data-tauri-drag-region="" />

      <div className="sakina-window-titlebar__title" data-tauri-drag-region="">
        <span className="sakina-window-titlebar__title-bg" aria-hidden="true" />
        <span className={`sakina-window-titlebar__title-text${isTitleChanging ? " sakina-window-titlebar__title-text--changing" : ""}`}>{title}</span>
      </div>
    </header>,
    document.body,
  );
}
