export type SidebarScrollAnchor = {
  readonly key: string;
  readonly top: number;
};

export function captureSidebarAnchor(
  scroller: HTMLElement,
): SidebarScrollAnchor | null {
  const top = scroller.getBoundingClientRect().top + scroller.clientTop;
  const bottom = top + scroller.clientHeight;
  const rows = scroller.querySelectorAll<HTMLElement>('[data-row-key]');
  for (const row of Array.from(rows).reverse()) {
    const box = row.getBoundingClientRect();
    const key = row.dataset.rowKey;
    if (key && box.height > 0 && box.top >= top && box.bottom <= bottom)
      return { key, top: box.top - top };
  }
  return null;
}
