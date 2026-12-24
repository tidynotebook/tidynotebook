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
 * word or a closing bracket, or between two quotes, and does not close directly
 * before a word. A script that puts no space between words, such as Chinese,
 * has no such limit, and Korean has none, because a particle follows its noun.
 */

// A vowel sign or an accent is a part of its word. The two signs that only
// change the look of an emoji are not.
const word = /(?![\ufe0e\ufe0f\u20e3])[\p{L}\p{M}\p{N}_]/u;

const scriptWithoutSpaces =
  /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}]/u;

/**
 * Whether a character is a part of a word that no mark can split. A command
 * that writes marks puts them outside such a word.
 */
export function joinsHighlight(character: string): boolean {
  return word.test(character) && !scriptWithoutSpaces.test(character);
}

/** The end of an operand, such as `f(a)`, `a[0]` and `"a"`. */
const closingBracket = /[)\]}]/;
const quote = /["'`\u2018\u2019\u201c\u201d]/;
const startsOperand = /["'`\u2018\u2019\u201c\u201d([{]/;

/** What one run of two equals signs can do. */
export type HighlightRun = { readonly open: boolean; readonly close: boolean };

/**
 * What the run between two characters can do. The edge of the text is an empty
 * string.
 */
export function highlightRun(before: string, after: string): HighlightRun {
  return {
    open:
      /\S/.test(after) &&
      !joinsHighlight(before) &&
      !closingBracket.test(before) &&
      !(quote.test(before) && startsOperand.test(after)),
    close: /\S/.test(before) && !joinsHighlight(after),
  };
}
