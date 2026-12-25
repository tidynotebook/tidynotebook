import { followVisibleArea, readVisibleArea } from './visible-area.ts';

type Box = Pick<DOMRect, 'top' | 'height'>;

/**
 * The line that the notices stand on, in a visible area from `top` to
 * `bottom`: above the sheets of a phone when `height` fits there, so a notice
 * covers no choice of a sheet, and else above the lowest footers.
 */
export function toastEdge(
  { top, bottom }: { readonly top: number; readonly bottom: number },
  height: number,
  sheets: readonly Box[],
  footers: readonly Box[],
): number {
  // The projected edge is right also while a sheet slides in.
  const above = Math.min(bottom, ...sheets.map((box) => bottom - box.height));
  if (above < bottom && above - top >= height) return above;
  return Math.min(
    bottom,
    ...footers.map((box) => Math.min(box.top, bottom - box.height)),
  );
}

const sheetGrip = '[data-sheet-drag]';
const sheetFooter = '[data-phone-sheet-footer], [data-menu-sheet-actions]';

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
  const marks = `${sheetGrip}, ${sheetFooter}`;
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
    );
    layer.style.bottom =
      edge === area.bottom
        ? ''
        : `${document.documentElement.clientHeight - edge}px`;
  };
  const resize =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
  const sync = (): void => {
    const before = [...sheets, ...footers];
    const grips = document.querySelectorAll(sheetGrip);
    sheets = [
      ...new Set(
        Array.from(
          grips,
          (grip) => grip.closest<HTMLElement>('[role="dialog"]') ?? [],
        ).flat(),
      ),
    ];
    footers = Array.from(document.querySelectorAll<HTMLElement>(sheetFooter));
    const now = [...sheets, ...footers];
    for (const element of before)
      if (!now.includes(element)) resize?.unobserve(element);
    for (const element of now)
      if (!before.includes(element)) resize?.observe(element);
    place();
  };
  const mutation = new MutationObserver((records) => {
    if (changesSheets(records)) sync();
    else if (sheets.length > 0 || footers.length > 0) place();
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
