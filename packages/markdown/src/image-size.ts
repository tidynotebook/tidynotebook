/**
 * The width of a picture, which stands at the end of its text: `![Rake|300](a)`.
 *
 * This is the form of Obsidian and of other Markdown tools. The number is in
 * CSS pixels. A height, as in `|300x200`, is read and not used, so a picture
 * keeps its proportions. In a cell of a table the bar has a backslash.
 *
 * When two people set a width at the same time, the text has both: `|300|200`.
 * The last one counts and no one is part of the words.
 */
export type SizedImageText = {
  /** The text with no width, for a reader. It is the start of the full text. */
  readonly alt: string;
  /** The width in CSS pixels, or null for the usual size. */
  readonly width: number | null;
};

/** A larger number stays in the text, so a year such as `|2024` is no width. */
const largestImageWidth = 1600;
const widthText = /^\s*([1-9]\d{0,3})(?:x\d{1,4})?\s*$/;

export function sizedImageText(text: string): SizedImageText {
  let end = text.length;
  let width: number | null = null;
  for (;;) {
    const bar = text.lastIndexOf('|', end - 1);
    const digits =
      end === 0 || bar < 0 ? null : widthText.exec(text.slice(bar + 1, end));
    const value = Number(digits?.[1] ?? Infinity);
    if (value > largestImageWidth) break;
    width ??= value;
    end = text[bar - 1] === '\\' ? bar - 1 : bar;
  }
  return width === null
    ? { alt: text, width }
    : { alt: text.slice(0, end).trimEnd(), width };
}

/** What stands after the words of a picture to give it a width. */
export function imageWidthEnd(width: number | null, inTable: boolean): string {
  return width === null ? '' : `${inTable ? '\\' : ''}|${String(width)}`;
}
