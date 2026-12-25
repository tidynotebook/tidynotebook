/** Where the Markdown of an attached image goes, and the line breaks of it. */
import { frontMatterLines, portableRelativePath } from '@tidynotebook/markdown';
import type { TextInsert } from '@tidynotebook/storage-browser';
import { blockBreakAfter } from './block-break.ts';
import type { UploadedImage } from './upload-image.ts';

/** A line of a list, a quote, a tip box, a table or indented code. */
const structuredLine = /^(?:\s+\S|[>|]|[-*+]\s|\d+[.)]\s)|\|/;

const lineAt = (text: string, offset: number) => {
  const start = offset === 0 ? 0 : text.lastIndexOf('\n', offset - 1) + 1;
  const end = text.indexOf('\n', offset);
  return { start, end: end === -1 ? text.length : end };
};

/** Whether the text around `offset` is one word. */
const splitsWord = (text: string, offset: number): boolean => {
  const { start, end } = lineAt(text, offset);
  return (
    /[\p{L}\p{N}][\p{M}\u200c\u200d]*['’]?$/u.test(text.slice(start, offset)) &&
    /^(?:[\p{L}\p{N}\p{M}\u200c\u200d]|['’][\p{L}\p{N}])/u.test(
      text.slice(offset, end),
    )
  );
};

/**
 * The nearest offset outside a word. The word is there when the person writes
 * on during the upload. A row of a table gets the image in the same cell.
 */
function outsideWord(text: string, offset: number): number {
  if (!splitsWord(text, offset)) return offset;
  const { start, end } = lineAt(text, offset);
  if (!text.slice(start, end).includes('|')) return end;
  const rest = /^(?:[\p{L}\p{N}\p{M}\u200c\u200d]|['’](?=[\p{L}\p{N}]))+/u.exec(
    text.slice(offset, end),
  );
  return offset + (rest?.[0].length ?? 0);
}

/** The end of the line that closes the properties, or -1. */
function propertiesEnd(text: string): number {
  const lines = frontMatterLines(text);
  return lines === null ? -1 : lineAt(text, lines.close).end;
}

/**
 * The insert of one image at `place`, or at the end of the note for `null`.
 *
 * After an image at the end or the start of a line of plain text, or before
 * another image, the caret goes
 * to the line below, so the image shows. A line break makes that line. A list, a quote
 * and a table get none, because a break there makes an empty line or ends
 * them.
 */
export function imageInsert(
  text: string,
  place: number | null,
  image: string,
): TextInsert {
  if (place === null) {
    const whole = `${blockBreakAfter(text)}${image}\n`;
    return { offset: text.length, text: whole, end: whole.length };
  }
  // Text before or in the properties would end them.
  const closed = propertiesEnd(text);
  if (place <= closed)
    return closed === text.length
      ? { offset: closed, text: `\n${image}\n`, end: image.length + 2 }
      : imageInsert(text, closed + 1, image);
  const offset = outsideWord(text, place);
  const { start, end } = lineAt(text, offset);
  const above =
    start === 0 ? '' : text.slice(lineAt(text, start - 1).start, start);
  const ownsEdge =
    text.slice(start, offset).trim() === '' ||
    text.slice(offset, end).trim() === '' ||
    text.startsWith('![', offset);
  const plain = ![above, text.slice(start, end)].some((line) =>
    structuredLine.test(line),
  );
  if (!ownsEdge || !plain) return { offset, text: image, end: image.length };
  // An empty line below takes the caret, so the note gets no second one.
  const below = end === text.length ? null : lineAt(text, end + 1);
  const hasRoom =
    offset === end &&
    below !== null &&
    text.slice(below.start, below.end).trim() === '';
  return {
    offset,
    text: hasRoom ? image : `${image}\n`,
    end: image.length + 1,
  };
}

/** The Markdown of an uploaded image in the note at `notePath`. */
export function imageMarkdown(
  notePath: string,
  { name, path }: Pick<UploadedImage, 'name' | 'path'>,
): string {
  return `![${name}](${portableRelativePath(notePath, path)})`;
}
