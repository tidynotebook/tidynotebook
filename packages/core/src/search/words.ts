/**
 * The words of a text, as search compares them.
 *
 * The search of the device, the names in the palette and the server read one
 * text through this module, so a word that one of them finds is a word for
 * the others too.
 */

/** Letters that no decomposition gives, with the letters a person types. */
const plainLetters: Readonly<Record<string, string>> = {
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  đ: 'd',
  ð: 'd',
  ł: 'l',
  ı: 'i',
  þ: 'th',
  ς: 'σ',
  '\u2019': "'",
};

const plainLetter = /[ßæœøđðłıþς\u2019]/g;
const beyondAscii = /[\u0080-\uffff]/;

/**
 * A text with no case, no accent and no width form, for a comparison.
 *
 * Only the general accents go. The voice marks of kana and the vowel signs of
 * the scripts of India are letters to their readers, so they stay.
 */
export function foldText(text: string): string {
  if (!beyondAscii.test(text)) return text.toLowerCase();
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .replace(plainLetter, (letter) => plainLetters[letter] ?? letter);
}

/** The scripts that write no space between two words. */
const unspacedScripts =
  '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}\\p{Script=Myanmar}\\u30fc';
const unspacedRun = new RegExp(`[${unspacedScripts}\\p{M}]+`, 'gu');
const unspaced = new RegExp(`[${unspacedScripts}]`, 'u');
const wordRun = /[\p{L}\p{N}\p{M}]+(?:'[\p{L}\p{N}\p{M}]+)*/gu;

/** One word of a folded text and its place in that text. */
export type TextWord = {
  readonly text: string;
  readonly from: number;
  readonly to: number;
  /** True for a run of a script that writes no space between two words. */
  readonly unspaced: boolean;
};

/** The words of a folded text, in order. */
export function wordsOf(folded: string): readonly TextWord[] {
  const found: TextWord[] = [];
  for (const match of folded.matchAll(wordRun)) {
    const run = match[0];
    if (!unspaced.test(run)) {
      found.push({
        text: run,
        from: match.index,
        to: match.index + run.length,
        unspaced: false,
      });
      continue;
    }
    let at = 0;
    const plain = (to: number): void => {
      if (to > at)
        found.push({
          text: run.slice(at, to),
          from: match.index + at,
          to: match.index + to,
          unspaced: false,
        });
    };
    for (const part of run.matchAll(unspacedRun)) {
      if (!unspaced.test(part[0])) continue;
      plain(part.index);
      at = part.index + part[0].length;
      found.push({
        text: part[0],
        from: match.index + part.index,
        to: match.index + at,
        unspaced: true,
      });
    }
    plain(run.length);
  }
  return found;
}

/**
 * The terms that an index keeps for one word.
 *
 * A run of a script without spaces has no known word bounds, so each pair of
 * neighbours is a term and the last character is one too. A search for any
 * part of the run then finds it. A word with an apostrophe is also kept
 * without it.
 */
export function indexTerms(word: TextWord): readonly string[] {
  if (!word.unspaced)
    return word.text.includes("'")
      ? [word.text.replaceAll("'", ''), ...word.text.split("'")]
      : [word.text];
  const letters = Array.from(word.text);
  return letters.map((letter, at) => letter + (letters[at + 1] ?? ''));
}

/** One part of a query that a note must hold. */
export type QueryPart = {
  /** The folded text of the part, with single spaces. */
  readonly text: string;
  /** The words that a note must hold. The last can be the start of a word. */
  readonly terms: readonly string[];
  /** True when the note must hold the text itself, and not only its words. */
  readonly exact: boolean;
};

/** The most parts of one query that a search reads. */
const maxQueryParts = 16;

/** The part of one word of a query. */
function wordPart(word: TextWord): QueryPart {
  if (!word.unspaced) {
    const text = word.text.replaceAll("'", '');
    return { text, terms: [text], exact: false };
  }
  const letters = Array.from(word.text);
  return {
    text: word.text,
    terms:
      letters.length === 1
        ? letters
        : letters
            .slice(0, -1)
            .map((letter, at) => letter + (letters[at + 1] ?? '')),
    exact: letters.length > 2,
  };
}

/**
 * The parts of a query: each word, and each phrase in quotes.
 *
 * A quote that a person did not close yet reads to the end, so the results
 * of a phrase already show while the person types it.
 */
export function queryParts(query: string): readonly QueryPart[] {
  const folded = foldText(query).replace(
    /[\u201c\u201d\u201e\u00ab\u00bb]/g,
    '"',
  );
  const parts: QueryPart[] = [];
  for (const [at, piece] of folded.split('"').entries()) {
    const words = wordsOf(piece);
    if (at % 2 === 0) {
      parts.push(...words.map(wordPart));
      continue;
    }
    const text = piece.replace(/\s+/g, ' ').trim();
    if (words.length === 0) continue;
    parts.push({
      text,
      terms: words.flatMap((word) => wordPart(word).terms),
      exact: true,
    });
  }
  return parts.slice(0, maxQueryParts);
}

/** The folded name of a note with its words. */
export type NameWords = {
  readonly text: string;
  readonly terms: readonly string[];
  /** How many letters the words of the name have together. */
  readonly letters: number;
};

/** The words of the name of a note. */
export function nameWords(name: string): NameWords {
  const text = foldText(name);
  const words = wordsOf(text);
  return {
    text,
    terms: words.flatMap(indexTerms),
    letters: words.reduce((sum, word) => sum + word.text.length, 0),
  };
}

/**
 * How well a name answers a query, or `null` when a part is not in it.
 *
 * Each part must be a word of the name or the start of one. A name that holds
 * little more than the query scores higher, and so does a whole word, so
 * `Budget` comes before `Budgeting apps compared`.
 */
export function nameScore(
  parts: readonly QueryPart[],
  name: NameWords,
): number | null {
  if (parts.length === 0) return null;
  let letters = 0;
  let whole = 0;
  for (const part of parts) {
    const [term] = part.terms;
    if (part.exact || part.terms.length > 1) {
      if (!name.text.includes(part.text)) return null;
      whole += 1;
    } else if (term === undefined) return null;
    else if (name.terms.includes(term)) whole += 1;
    else if (!name.terms.some((word) => word.startsWith(term))) return null;
    letters += part.text.length;
  }
  const first = parts[0]?.text ?? '';
  return (
    4 * Math.min(1, letters / Math.max(1, name.letters)) +
    2 * (whole / parts.length) +
    (name.text.startsWith(first) ? 1 : 0)
  );
}
