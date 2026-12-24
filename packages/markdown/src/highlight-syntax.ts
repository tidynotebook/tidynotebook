/**
 * The rule of a highlight: `==text==`.
 *
 * No standard of Markdown has a highlight, and this is the form that Obsidian,
 * Typora and others read. The parser of this package and the parser of the
 * editor both read this one rule, so both open and close a highlight at the
 * same places.
 *
 * A run of exactly two equals signs is a mark. It opens before a character that
 * is no space, and closes after one. A comparison in a text such as
 * `a==b && c==d` holds two such runs, so a run does not open directly after a
 * word and does not close directly before one. A script that puts no space
 * between words, such as Chinese, has no such limit.
 */

const word = /[\p{L}\p{N}_]/u;

const scriptWithoutSpaces =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

function joinsWord(character: string): boolean {
  return word.test(character) && !scriptWithoutSpaces.test(character);
}

/** What one run of two equals signs can do. */
export type HighlightRun = { readonly open: boolean; readonly close: boolean };

/**
 * What the run between two characters can do. The edge of the text is an empty
 * string.
 */
export function highlightRun(before: string, after: string): HighlightRun {
  return {
    open: /\S/.test(after) && !joinsWord(before),
    close: /\S/.test(before) && !joinsWord(after),
  };
}
