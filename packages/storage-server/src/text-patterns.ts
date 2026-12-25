/**
 * Patterns that find a folded text in a text that is not folded.
 *
 * A fold takes the case, the accents and the width forms from a text. The
 * database cannot fold a note as `foldText` does, so each letter of a pattern
 * names every character that has this letter as its fold. A pattern works the
 * same with each collation, because it leaves no case to PostgreSQL.
 */
import { foldText, wordsOf } from '@tidynotebook/core';

/**
 * The characters beyond ASCII that a fold can change. The large blocks between
 * them are ideographs and syllables, which stay as they are.
 */
const foldedBlocks = [
  [0x80, 0x33ff],
  [0xf900, 0xffff],
  [0x1d400, 0x1d7ff],
] as const;

/** The marks that a fold removes. */
const marks = String.raw`[\u0300-\u036f\ufe0e\ufe0f]*`;

type Variants = {
  /** For each letter, the other characters with this fold. */
  readonly letters: ReadonlyMap<string, string>;
  /** For the first letter of `ss` or `ae`, these folds and their characters. */
  readonly groups: ReadonlyMap<string, readonly (readonly [string, string])[]>;
};

function readVariants(): Variants {
  const found = new Map<string, string>();
  const add = (code: number): void => {
    const character = String.fromCodePoint(code);
    const folded = foldText(character);
    if (folded !== '' && folded !== character)
      found.set(folded, (found.get(folded) ?? '') + character);
  };
  for (let code = 0x41; code <= 0x5a; code += 1) add(code);
  for (const [from, to] of foldedBlocks)
    for (let code = from; code <= to; code += 1)
      if (code < 0xd800 || code > 0xdfff) add(code);
  const letters = new Map<string, string>();
  const groups = new Map<string, [string, string][]>();
  for (const [folded, characters] of found) {
    const [first = '', ...rest] = folded;
    if (rest.length === 0) letters.set(folded, characters);
    else {
      const group = groups.get(first) ?? [];
      groups.set(first, group);
      group.push([folded, characters]);
    }
  }
  for (const group of groups.values())
    group.sort(([left], [right]) => right.length - left.length);
  return { letters, groups };
}

const variants = readVariants();

const escaped = (text: string): string =>
  text.replace(/[!-/:-@[-`{-~]/g, String.raw`\$&`);

/** The pattern of one letter with its marks. */
function letterPattern(letter: string): string {
  const others = variants.letters.get(letter);
  return others === undefined
    ? escaped(letter) + marks
    : `[${escaped(letter)}${escaped(others)}]${marks}`;
}

/**
 * The pattern that finds a folded text. `between` stands after each letter, for
 * a sign that a text can have there.
 */
export function textPattern(folded: string, between = ''): string {
  let pattern = '';
  let at = 0;
  while (at < folded.length) {
    const letter = String.fromCodePoint(folded.codePointAt(at) ?? 0);
    const start = at;
    const group = variants.groups
      .get(letter)
      ?.find(([text]) => folded.startsWith(text, start));
    if (group === undefined) {
      pattern += letterPattern(letter);
      at += letter.length;
    } else {
      const [text, characters] = group;
      const single = Array.from(text, letterPattern);
      pattern += `(?:${single.join(between)}|[${escaped(characters)}]${marks})`;
      at += text.length;
    }
    if (at < folded.length) pattern += between;
  }
  return pattern;
}

/** The pattern of a word that a text can have with an apostrophe, as `it's`. */
export const wordPattern = (word: string): string =>
  textPattern(word, `(?:${letterPattern("'")})?`);

/** The pattern that finds words that are no part of a longer word. */
export function wholeWordsPattern(words: string): string {
  const pattern = textPattern(words);
  return wordsOf(words).some(({ unspaced }) => unspaced)
    ? pattern
    : `(?<![[:alnum:]])${pattern}(?![[:alnum:]])`;
}
