/** The most text of a note that a preview card draws. */
export const previewLength = 4000;

/** The start of a note for a preview, cut between two blocks or two lines. */
export function previewSource(text: string, length = previewLength): string {
  if (text.length <= length) return text;
  const start = text.slice(0, length);
  const cut = [start.lastIndexOf('\n\n'), start.lastIndexOf('\n')].find(
    (at) => at > length / 2,
  );
  return `${start.slice(0, cut ?? length).trimEnd()}\n\n…`;
}

type PressedKey = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey'>;

const modifierKeys = new Set([
  'Alt',
  'AltGraph',
  'CapsLock',
  'Control',
  'Fn',
  'Meta',
  'Shift',
]);

/** Whether a key goes on with the note. A copy from the card does not. */
export function keyEndsPreview(pressed: PressedKey): boolean {
  if (modifierKeys.has(pressed.key)) return false;
  const isCopy =
    (pressed.ctrlKey || pressed.metaKey) &&
    (pressed.code === 'KeyC' || pressed.key.toLowerCase() === 'c');
  return !isCopy;
}

export type Box = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;
type Point = { readonly x: number; readonly y: number };

/** The room around the boxes that a hand can miss. */
const slack = 6;

function holds({ left, top, right, bottom }: Box, { x, y }: Point): boolean {
  return (
    x >= left - slack &&
    x <= right + slack &&
    y >= top - slack &&
    y <= bottom + slack
  );
}

/** Whether a pointer is on a link, on its card, or on the way between them. */
export function onLinkOrCard(link: Box, card: Box, point: Point): boolean {
  if (holds(link, point) || holds(card, point)) return true;
  const top = Math.min(link.bottom, card.bottom);
  const bottom = Math.max(link.top, card.top);
  return holds(
    {
      left: Math.max(link.left, card.left),
      right: Math.min(link.right, card.right),
      top,
      bottom,
    },
    point,
  );
}
