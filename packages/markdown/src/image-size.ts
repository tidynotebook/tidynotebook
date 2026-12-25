/**
 * The width of a picture, which stands at the end of its text: `![Rake|300](a)`.
 *
 * This is the form of Obsidian and of other Markdown tools. The number is in
 * CSS pixels. A height, as in `|300x200`, is read and not used, so a picture
 * keeps its proportions. In a cell of a table the bar has a backslash.
 */
export type SizedImageText = {
  /** The text with no width, for a reader. */
  readonly alt: string;
  /** The width in CSS pixels, or null for the usual size. */
  readonly width: number | null;
};

const widthText = /^\s*([1-9]\d{0,3})(?:x\d{1,4})?\s*$/;

export function sizedImageText(text: string): SizedImageText {
  const bar = text.lastIndexOf('|');
  const width = bar < 0 ? null : widthText.exec(text.slice(bar + 1));
  return width === null
    ? { alt: text, width: null }
    : {
        alt: text.slice(0, bar).replace(/\\$/, '').trimEnd(),
        width: Number(width[1]),
      };
}

/** The text of a picture with another width, or with none. */
export function withImageWidth(
  text: string,
  width: number | null,
  inTable: boolean,
): string {
  const { alt } = sizedImageText(text);
  return width === null ? alt : `${alt}${inTable ? '\\' : ''}|${String(width)}`;
}
