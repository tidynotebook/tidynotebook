import { horizontalScrollEdges } from './scroll-edges.ts';
import { ownScrollEdge } from './observe-scroll-edges.ts';

export function observeHorizontalScrollEdges(
  row: HTMLElement | null,
  onResize?: () => void,
) {
  const column = row?.parentElement;
  if (!row || !column) return;
  const update = () => {
    const edges = horizontalScrollEdges(
      row.scrollLeft,
      row.scrollWidth - row.clientWidth,
    );
    column.toggleAttribute('data-scroll-start', edges.start);
    column.toggleAttribute('data-scroll-end', edges.end);
  };
  const sizes = new ResizeObserver(() => {
    onResize?.();
    update();
  });
  const observeSizes = () => {
    sizes.disconnect();
    sizes.observe(row);
    for (const child of row.children) sizes.observe(child);
    update();
  };
  const children = new MutationObserver(observeSizes);
  children.observe(row, { childList: true });
  row.addEventListener('scroll', update, { passive: true });
  observeSizes();
  return () => {
    row.removeEventListener('scroll', update);
    children.disconnect();
    sizes.disconnect();
  };
}

/** Connect a native scroller to fixed regions without changing its document. */
export function observeElementScrollEdges(root: HTMLElement): () => void {
  const frame =
    root.closest('[data-scroll-frame]') ?? root.parentElement?.parentElement;
  const edges = frame
    ? Array.from(
        frame.querySelectorAll<HTMLElement>('[data-scroll-edge]'),
      ).filter((edge) => edge.closest('[data-scroll-frame]') === frame)
    : [];
  let releases: (() => void)[] = [];
  const update = () => {
    releases = edges.map((edge) =>
      ownScrollEdge(
        edge,
        root,
        edge.dataset.scrollEdge === 'above'
          ? root.scrollTop > 1
          : root.scrollTop + root.clientHeight < root.scrollHeight - 1,
      ),
    );
  };
  root.addEventListener('scroll', update, { passive: true });
  const observer =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
  observer?.observe(root);
  if (root.firstElementChild) observer?.observe(root.firstElementChild);
  update();
  return () => {
    root.removeEventListener('scroll', update);
    observer?.disconnect();
    for (const release of releases) release();
  };
}
