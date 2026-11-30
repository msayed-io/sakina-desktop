/**
 * Hidden staging box for the reader's OWN page renderer.
 *
 * The surface must be sampled from the real page — same component, same fonts,
 * same line boxes — so this mounts `MushafPageRenderer` off-screen at an exact
 * CSS size and resolves once the page itself reports ready (`onStatusChange`)
 * and its fonts are loaded. It renders nothing visible and takes no input.
 */
import { useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import MushafPageRenderer from '@/components/MushafPageRenderer';
import type { MushafPageRenderStatus, MushafPageTheme } from '@/components/MushafPageRenderer';
import '@/mushaf-engine/mushaf-fold.css';

export interface SurfaceStageHandle {
  acquire: (pageId: number, cssWidth: number, cssHeight: number, signal: AbortSignal) => Promise<HTMLElement>;
  release: (pageId: number) => void;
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
  /** Page width in em units of the reader's page box (17). */
  pageWidthEm?: number;
}

interface Waiter {
  resolve: (el: HTMLElement) => void;
  reject: (err: unknown) => void;
  signal: AbortSignal;
  onAbort: () => void;
}

const SurfaceStage = forwardRef<SurfaceStageHandle, Props>(function SurfaceStage(
  { theme, pageWidthEm = 17 },
  ref,
) {
  const [pages, setPages] = useState<StagedPage[]>([]);
  const waiters = useRef(new Map<number, Waiter>());
  const nodes = useRef(new Map<number, HTMLDivElement | null>());
  const nonce = useRef(0);

  const release = useCallback((pageId: number) => {
    setPages((current) => current.filter((p) => p.pageId !== pageId));
    nodes.current.delete(pageId);
    const waiter = waiters.current.get(pageId);
    if (waiter) {
      waiter.signal.removeEventListener('abort', waiter.onAbort);
      waiters.current.delete(pageId);
    }
  }, []);

  const acquire = useCallback(
    (pageId: number, cssWidth: number, cssHeight: number, signal: AbortSignal) =>
      new Promise<HTMLElement>((resolve, reject) => {
        const existing = nodes.current.get(pageId)?.querySelector<HTMLElement>('.qcf-page');
        if (existing) {
          resolve(existing);
          return;
        }
        const onAbort = () => {
          waiters.current.delete(pageId);
          reject(new DOMException('aborted', 'AbortError'));
        };
        waiters.current.set(pageId, { resolve, reject, signal, onAbort });
        signal.addEventListener('abort', onAbort, { once: true });
        nonce.current += 1;
        setPages((current) => [
          ...current.filter((p) => p.pageId !== pageId),
          { pageId, width: cssWidth, height: cssHeight, fontSize: cssWidth / pageWidthEm, nonce: nonce.current },
        ]);
      }),
    [pageWidthEm],
  );

  useImperativeHandle(ref, () => ({ acquire, release }), [acquire, release]);

  const handleStatus = useCallback((status: MushafPageRenderStatus) => {
    if (!status.ready) return;
    const node = nodes.current.get(status.pageNumber);
    const waiter = waiters.current.get(status.pageNumber);
    if (!node || !waiter) return;
    void document.fonts.ready.then(() => {
      const el = node.querySelector<HTMLElement>('.qcf-page');
      if (!el) return;
      waiters.current.delete(status.pageNumber);
      waiter.signal.removeEventListener('abort', waiter.onAbort);
      waiter.resolve(el);
    });
  }, []);

  useEffect(() => () => {
    waiters.current.forEach((w) => w.signal.removeEventListener('abort', w.onAbort));
    waiters.current.clear();
  }, []);

  return (
    <div className="mushaf-surface-stage" aria-hidden="true" data-mushaf-surface-stage="">
      {pages.map((p) => (
        <div
          key={p.pageId}
          ref={(el) => {
            nodes.current.set(p.pageId, el);
          }}
          style={{ width: p.width, height: p.height, overflow: 'hidden' }}
        >
          <MushafPageRenderer
            pageNumber={p.pageId}
            fontSize={p.fontSize}
            theme={theme}
            highlightedVerseKey={null}
            selectedVerseKey={null}
            playingVerseKey={null}
            onStatusChange={handleStatus}
            onWordLongPressStart={() => undefined}
            onWordLongPressEnd={() => undefined}
          />
        </div>
      ))}
    </div>
  );
});

export default SurfaceStage;
