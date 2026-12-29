import { followVisibleArea, readVisibleArea } from './visible-area.ts';

type Box = Pick<DOMRect, 'top' | 'height'>;

/**
 * The line that the notices stand on, in a visible area from `top` to
 * `bottom`: above the sheets of a phone when `height` fits there, so a notice
 * covers no choice of a sheet, and else above the lowest footers. `rows` are
 * the action rows of the dialogs in the middle of the screen. A notice stands
 * below such a row when it fits there, and else above it.
 */
export function toastEdge(
  { top, bottom }: { readonly top: number; readonly bottom: number },
  height: number,
  sheets: readonly Box[],
  footers: readonly Box[],
  rows: readonly Box[] = [],
): number {
  // The projected edge is right also while a sheet slides in.
  const above = Math.min(bottom, ...sheets.map((box) => bottom - box.height));
  if (above < bottom && above - top >= height) return above;
  const edge = Math.min(
    bottom,
    ...footers.map((box) => Math.min(box.top, bottom - box.height)),
  );
  const covered = rows.filter((box) => box.top + box.height > edge - height);
  return Math.min(edge, ...covered.map((box) => box.top));
}

const sheetGrip = '[data-sheet-drag]';
const sheetFooter = '[data-phone-sheet-footer], [data-menu-sheet-actions]';
const dialogRow = '[data-dialog-footer]:not([data-phone-sheet-footer])';

/**
 * Whether a sheet or a footer came or went. Only the changed nodes are
 * searched, because a search of the page at each key press is slow in a long
 * list.
 */
export function changesSheets(
  records: readonly {
    readonly type: string;
    readonly addedNodes: Iterable<object>;
    readonly removedNodes: Iterable<object>;
  }[],
): boolean {
  const marks = `${sheetGrip}, ${sheetFooter}, ${dialogRow}`;
  return records.some(
    ({ type, addedNodes, removedNodes }) =>
      type === 'attributes' ||
      [...addedNodes, ...removedNodes].some(
        (node) =>
          node instanceof Element &&
          (node.matches(marks) || node.querySelector(marks) !== null),
      ),
  );
}

export function followToastPosition(layer: HTMLElement): () => void {
  let sheets: HTMLElement[] = [];
  let footers: HTMLElement[] = [];
  let rows: HTMLElement[] = [];
  const boxes = (elements: readonly HTMLElement[]): Box[] =>
    elements
      .filter((element) => !element.closest('[inert]'))
      .map((element) => element.getBoundingClientRect())
      .filter((box) => box.height > 0);
  const place = (): void => {
    const area = readVisibleArea();
    const edge = toastEdge(
      area,
      layer.offsetHeight,
      boxes(sheets),
      boxes(footers),
      boxes(rows),
    );
    layer.style.bottom =
      edge === area.bottom
        ? ''
        : `${document.documentElement.clientHeight - edge}px`;
  };
  const resize =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
  const sync = (): void => {
    const before = [...sheets, ...footers, ...rows];
    const grips = document.querySelectorAll(sheetGrip);
    sheets = [
      ...new Set(
        Array.from(
          grips,
          // The same header is in the panel of Settings on a wide screen.
          (grip) => grip.closest<HTMLElement>('.phone-sheet') ?? [],
        ).flat(),
      ),
    ];
    footers = Array.from(document.querySelectorAll<HTMLElement>(sheetFooter));
    rows = Array.from(document.querySelectorAll<HTMLElement>(dialogRow));
    const now = [...sheets, ...footers, ...rows];
    for (const element of before)
      if (!now.includes(element)) resize?.unobserve(element);
    for (const element of now)
      if (!before.includes(element)) resize?.observe(element);
    place();
  };
  const mutation = new MutationObserver((records) => {
    if (changesSheets(records)) sync();
    else if (sheets.length + footers.length + rows.length > 0) place();
  });
  mutation.observe(document.body, {
    subtree: true,
    childList: true,
    attributeFilter: ['inert'],
  });
  const stop = followVisibleArea(place);
  sync();
  return () => {
    stop();
    mutation.disconnect();
    resize?.disconnect();
  };
}
