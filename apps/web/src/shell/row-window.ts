/** Shared browser types and scroll-container lookup for content-sized lists. */
/** How many rows a window keeps on each side of the visible ones. */
export const defaultOverscan = 8;

/**
 * What a list reads from its window.
 *
 * A list renders the rows of `indexes` and no other range, so the row that it
 * keeps for the focus is always among the rows it renders.
 */
export type RowWindowAnchor = {
  readonly index: number;
  readonly top: number;
};

export type RowWindowControl = {
  /**
   * The indexes of the rendered rows in document order: the window, and the
   * kept row next to it when that row is outside the window.
   */
  readonly indexes: readonly number[];
  /** The list element. Its direct children are the rendered rows. */
  readonly listRef: (element: HTMLElement | null) => void;
  /** Scrolls the box that holds the list, so the row is in view. */
  readonly reveal: (index: number, anchor?: RowWindowAnchor) => void;
};

/** The nearest ancestor that scrolls, which is where a list sits. */
export function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (
    let parent = element.parentElement;
    parent !== null;
    parent = parent.parentElement
  ) {
    const overflow = getComputedStyle(parent).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return parent;
  }
  return null;
}

/** The lengths of `lib/display-settings.ts` that change every row at once. */
export function rowSpacing(): string {
  const { style } = document.documentElement;
  return ['--spacing-tree-row', '--spacing-list-row']
    .map((name) => style.getPropertyValue(name))
    .join();
}

/** Writes the space that stands for the rows outside the document. */
export function writeRowSpace(
  list: HTMLElement,
  { before, after }: { readonly before: number; readonly after: number },
): void {
  list.dataset.windowBefore = String(before);
  list.dataset.windowAfter = String(after);
  list.style.paddingTop = `${before}px`;
  list.style.paddingBottom = `${after}px`;
}

const waiting = new Map<HTMLElement, () => void>();
let frame: number | null = null;

/**
 * Measures a list in the next frame.
 *
 * Lists that share one scroller run from the top of the page to the bottom.
 * A list reads its place in the view, and that place is right only after the
 * lists above it are corrected.
 */
function measureSoon(list: HTMLElement, measure: () => void): void {
  waiting.set(list, measure);
  frame ??= requestAnimationFrame(() => {
    frame = null;
    const lists = [...waiting].sort(([one], [other]) =>
      one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING
        ? -1
        : 1,
    );
    waiting.clear();
    for (const [, run] of lists) run();
  });
}

const placeKeepers = new WeakMap<HTMLElement, number>();

/** Stops the scroll correction of the browser while a list keeps the place. */
function keepPlace(scroller: HTMLElement): () => void {
  const change = (by: number) => {
    const count = (placeKeepers.get(scroller) ?? 0) + by;
    placeKeepers.set(scroller, count);
    scroller.style.overflowAnchor = count > 0 ? 'none' : '';
  };
  change(1);
  return () => change(-1);
}

/** Measures a list after each scroll and each change of a size. */
export function watchRows(list: HTMLElement, measure: () => void): () => void {
  const scroller = scrollerOf(list);
  const release = scroller && keepPlace(scroller);
  const schedule = () => measureSoon(list, measure);
  const observer = new ResizeObserver(schedule);
  observer.observe(list);
  for (const child of list.children) observer.observe(child);
  if (scroller) observer.observe(scroller);
  const target = scroller ?? window;
  target.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  return () => {
    observer.disconnect();
    target.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', schedule);
    waiting.delete(list);
    release?.();
  };
}
