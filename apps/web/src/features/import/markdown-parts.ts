/**
 * The parts of a long note that stand alone.
 *
 * To read a long note takes seconds on a slow device, and the page does not
 * answer in that time. A part alone reads the same as in its note, so the
 * import can stop for a moment between two parts.
 */
import { markdownLimits, parseMarkdown } from '@tidynotebook/markdown';

export type NotePart = {
  readonly text: string;
  /** Whether the parser read this part, so that it is inside the limits. */
  readonly isRead: boolean;
};

/** A shorter note goes through at once. */
const longNote = 32 * 1024;
const partLetters = 8 * 1024;

const elements = /<(?!(?:br|hr|img|input|wbr)\b)[a-z][\w-]*[\s/>]/gi;
const definition = /^[ >\t]*\[(?!\^)[^\]\n]+\]:/m;

/** Whether no part of a note needs another one. */
function divides(text: string): boolean {
  return (
    text.length >= longNote &&
    // An element that stays open counts for the depth of the whole note.
    (text.match(elements)?.length ?? 0) <= markdownLimits.maxNestingDepth &&
    // A definition decides what two brackets in another part mean.
    !(text.includes('[[') && definition.test(text))
  );
}

/**
 * The length of the blocks at the start of a text that later lines cannot
 * change, or 0. That is each block before the last one.
 */
function completeLength(text: string): number {
  for (const { position } of parseMarkdown(text).children.toReversed()) {
    const at = text.lastIndexOf('\n', (position?.start.offset ?? 0) - 1) + 1;
    if (at === 0) return 0;
    // Three hyphens at the start of a part would open the properties.
    if (
      /\n[ \t]*\r?\n$/.test(text.slice(Math.max(0, at - 80), at)) &&
      !text.startsWith('---', at)
    )
      return at;
  }
  return 0;
}

/**
 * Gives a note in parts. It throws a `MarkdownLimitError` for a part that is
 * outside the limits.
 */
export async function* partsOf(
  text: string,
  breathe: () => Promise<void>,
): AsyncGenerator<NotePart> {
  let start = 0;
  let size = divides(text) ? partLetters : text.length;
  while (start + size < text.length) {
    const end = text.indexOf('\n', start + size) + 1;
    if (end === 0) break;
    const length = completeLength(text.slice(start, end));
    if (length > 0) {
      yield { text: text.slice(start, start + length), isRead: true };
      start += length;
      size = partLetters;
    } else {
      // One block is longer, such as a long list.
      size *= 2;
      await breathe();
    }
  }
  yield { text: text.slice(start), isRead: false };
}
