/**
 * Measures the rendered QCF words as placed by the reader and returns a single
 * scale that keeps every line inside its own safe content box. This changes no
 * verse order, word spacing rules, or page data; it only prevents glyph runs
 * from crossing the page's inner margins.
 */
export function fitScaleForText(
  containerWidth: number,
  contentWidth: number,
  safetyInset = 1.5,
): number {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) return 1;
  if (!Number.isFinite(contentWidth) || contentWidth <= 0) return 1;

  const inset = Number.isFinite(safetyInset) ? Math.max(0, safetyInset) : 0;
  const safeWidth = Math.max(0, containerWidth - inset);
  if (contentWidth <= safeWidth) return 1;
  return Math.min(1, safeWidth / contentWidth);
}

export function measureQcfTextScale(root: HTMLElement, safetyInset = 1.5): number {
  let scale = 1;

  for (const line of Array.from(root.querySelectorAll<HTMLElement>('.qcf-line'))) {
    const lineRect = line.getBoundingClientRect();
    if (lineRect.width <= 0) continue;

    const words = Array.from(line.querySelectorAll<HTMLElement>('.qcf-word'));
    const rects = words.length
      ? words.map((word) => word.getBoundingClientRect()).filter((rect) => rect.width > 0.25)
      : (() => {
          const range = document.createRange();
          range.selectNodeContents(line);
          return Array.from(range.getClientRects()).filter((rect) => rect.width > 0.25);
        })();

    if (!rects.length) continue;
    const left = Math.min(...rects.map((rect) => rect.left));
    const right = Math.max(...rects.map((rect) => rect.right));
    scale = Math.min(scale, fitScaleForText(lineRect.width, right - left, safetyInset));
  }

  return scale;
}
