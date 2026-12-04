/**
 * Hidden staging box for the reader's own page renderer.
 * It captures the actual page at its planned CSS size and current visual state;
 * the source renderer and QCF fonts remain the single source of truth.
 */
import { Component, useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import type { ReactNode } from 'react';
import MushafPageRenderer from '@/components/MushafPageRenderer';
import type { MushafPageRenderStatus, MushafPageTheme } from '@/components/MushafPageRenderer';
import '@/mushaf-engine/mushaf-fold.css';

export interface SurfaceStageLease {
  element: HTMLElement;
  release: () => void;
}

export interface SurfaceStageHandle {
  acquire: (pageId: number, cssWidth: number, cssHeight: number, signal: AbortSignal) => Promise<SurfaceStageLease>;
}

interface StagedPage {
  pageId: number;
  width: number;
  height: number;
  fontSize: number;
  nonce: number;
}

interface Props {
  theme: MushafPageTheme;
  highlightedVerseKey: string | null;
  selectedVerseKey: string | null;
  playingVerseKey: string | null;
  /** Page width in em units of the reader's page box (17). */
  pageWidthEm?: number;
}

interface Waiter {
  nonce: number;
  resolve: (lease: SurfaceStageLease) => void;
  reject: (err: unknown) => void;
  signal: AbortSignal;
  onAbort: () => void;
  observer?: MutationObserver;
}

interface PageRenderErrorBoundaryProps {
  children: ReactNode;
  onError: (error: unknown) => void;
}

interface PageRenderErrorBoundaryState {
  hasError: boolean;
}

class PageRenderErrorBoundary extends Component<PageRenderErrorBoundaryProps, PageRenderErrorBoundaryState> {
  state: PageRenderErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): PageRenderErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    this.props.onError(error);
  }

  render() {
    return this.state.hasError ? null : this.props.children;
  }
}

function getReadyLivePage(pageId: number, cssWidth: number, cssHeight: number): HTMLElement | null {
  const page = document.querySelector<HTMLElement>(
    `.mushaf-spread-surface[aria-busy="false"] .mushaf-spread-pages--ready .qcf-page[data-mushaf-page="${pageId}"]`,
  );
  if (!page) return null;
  const rect = page.getBoundingClientRect();
  const style = getComputedStyle(page);
  const fontReady = document.fonts.check(`${style.fontSize} "${style.fontFamily.replaceAll('"', '')}"`);
  return Math.abs(rect.width - cssWidth) < 0.75
    && Math.abs(rect.height - cssHeight) < 0.75
    && fontReady
    && page.querySelector('.qcf-word')
    ? page
    : null;
}

const SurfaceStage = forwardRef<SurfaceStageHandle, Props>(function SurfaceStage(
  { theme, highlightedVerseKey, selectedVerseKey, playingVerseKey, pageWidthEm = 17 },
  ref,
) {
  const [pages, setPages] = useState<StagedPage[]>([]);
  const waiters = useRef(new Map<number, Waiter>());
  const nodes = useRef(new Map<number, HTMLDivElement | null>());
  const activeNonces = useRef(new Map<number, number>());
  const nonce = useRef(0);

  const clearOwnedPage = useCallback((pageId: number, requestNonce: number) => {
    if (activeNonces.current.get(pageId) !== requestNonce) return;
    setPages((current) => current.filter((page) => page.pageId !== pageId || page.nonce !== requestNonce));
    nodes.current.delete(pageId);
    activeNonces.current.delete(pageId);
  }, []);

  const acquire = useCallback(
      (pageId: number, cssWidth: number, cssHeight: number, signal: AbortSignal) =>
      new Promise<SurfaceStageLease>((resolve, reject) => {
        const livePage = getReadyLivePage(pageId, cssWidth, cssHeight);
        if (livePage && !signal.aborted) {
          resolve({ element: livePage, release: () => undefined });
          return;
        }

        const previous = waiters.current.get(pageId);
        if (previous) {
          previous.signal.removeEventListener('abort', previous.onAbort);
          waiters.current.delete(pageId);
          previous.reject(new DOMException('superseded', 'AbortError'));
        }

        nonce.current += 1;
        const requestNonce = nonce.current;
        activeNonces.current.set(pageId, requestNonce);
        const onAbort = () => {
          const waiter = waiters.current.get(pageId);
          if (!waiter || waiter.nonce !== requestNonce) return;
          waiters.current.delete(pageId);
          waiter.observer?.disconnect();
          signal.removeEventListener('abort', onAbort);
          clearOwnedPage(pageId, requestNonce);
          reject(new DOMException('aborted', 'AbortError'));
        };
        const waiter: Waiter = { nonce: requestNonce, resolve, reject, signal, onAbort };
        waiters.current.set(pageId, waiter);
        signal.addEventListener('abort', onAbort, { once: true });
        if (signal.aborted) {
          onAbort();
          return;
        }

        waiter.observer = new MutationObserver(() => {
          const currentWaiter = waiters.current.get(pageId);
          const page = getReadyLivePage(pageId, cssWidth, cssHeight);
          if (!page || currentWaiter !== waiter || signal.aborted) return;
          waiter.observer?.disconnect();
          waiters.current.delete(pageId);
          signal.removeEventListener('abort', onAbort);
          clearOwnedPage(pageId, requestNonce);
          resolve({ element: page, release: () => undefined });
        });
        waiter.observer.observe(document.documentElement, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['aria-busy'],
        });

        setPages((current) => [
          ...current.filter((page) => page.pageId !== pageId),
          {
            pageId,
            width: cssWidth,
            height: cssHeight,
            fontSize: cssWidth / pageWidthEm,
            nonce: requestNonce,
          },
        ]);
      }),
    [clearOwnedPage, pageWidthEm],
  );

  useImperativeHandle(ref, () => ({ acquire }), [acquire]);

  const handleStatus = useCallback((requestNonce: number, status: MushafPageRenderStatus) => {
    const waiter = waiters.current.get(status.pageNumber);
    if (!waiter || waiter.nonce !== requestNonce) return;

    if (status.error) {
      waiters.current.delete(status.pageNumber);
      waiter.observer?.disconnect();
      waiter.signal.removeEventListener('abort', waiter.onAbort);
      clearOwnedPage(status.pageNumber, requestNonce);
      waiter.reject(new Error(status.error));
      return;
    }
    if (!status.ready) return;

    const node = nodes.current.get(status.pageNumber);
    if (!node) {
      waiters.current.delete(status.pageNumber);
      waiter.observer?.disconnect();
      waiter.signal.removeEventListener('abort', waiter.onAbort);
      clearOwnedPage(status.pageNumber, requestNonce);
      waiter.reject(new Error(`surface-stage-node-missing:${status.pageNumber}`));
      return;
    }

    void document.fonts.ready.then(() => {
      const current = waiters.current.get(status.pageNumber);
      if (current !== waiter || current.nonce !== requestNonce || waiter.signal.aborted) return;
      const el = node.querySelector<HTMLElement>('.qcf-page');
      if (!el) {
        waiters.current.delete(status.pageNumber);
        waiter.observer?.disconnect();
        waiter.signal.removeEventListener('abort', waiter.onAbort);
        clearOwnedPage(status.pageNumber, requestNonce);
        waiter.reject(new Error(`surface-stage-page-missing:${status.pageNumber}`));
        return;
      }
      waiters.current.delete(status.pageNumber);
      waiter.observer?.disconnect();
      waiter.signal.removeEventListener('abort', waiter.onAbort);
      waiter.resolve({
        element: el,
        release: () => clearOwnedPage(status.pageNumber, requestNonce),
      });
    });
  }, [clearOwnedPage]);

  useEffect(() => () => {
    waiters.current.forEach((waiter) => {
      waiter.signal.removeEventListener('abort', waiter.onAbort);
      waiter.reject(new DOMException('aborted', 'AbortError'));
    });
    waiters.current.clear();
    activeNonces.current.clear();
    nodes.current.clear();
  }, []);

  return (
    <div className="mushaf-surface-stage" aria-hidden="true" data-mushaf-surface-stage="">
      {pages.map((page) => (
        <div
          key={`${page.pageId}-${page.nonce}`}
          ref={(element) => {
            if (activeNonces.current.get(page.pageId) !== page.nonce) return;
            if (element) nodes.current.set(page.pageId, element);
            else nodes.current.delete(page.pageId);
          }}
          style={{ width: page.width, height: page.height, overflow: 'hidden' }}
        >
          <PageRenderErrorBoundary
            onError={(error) => handleStatus(page.nonce, {
              pageNumber: page.pageId,
              ready: false,
              error: error instanceof Error ? error.message : 'surface-stage-render-error',
            })}
          >
            <MushafPageRenderer
              pageNumber={page.pageId}
              fontSize={page.fontSize}
              theme={theme}
              highlightedVerseKey={highlightedVerseKey}
              selectedVerseKey={selectedVerseKey}
              playingVerseKey={playingVerseKey}
              onStatusChange={(status) => handleStatus(page.nonce, status)}
              onWordLongPressStart={() => undefined}
              onWordLongPressEnd={() => undefined}
            />
          </PageRenderErrorBoundary>
        </div>
      ))}
    </div>
  );
});

export default SurfaceStage;
