/**
 * The way from a search result to its place in the note.
 *
 * An excerpt comes from the text that a reader sees, and the editor holds the
 * Markdown source, so an offset of one means nothing in the other. The words
 * are the same in both. The place is the one whose words around it agree best
 * with the words of the excerpt, also when links or marks stand between them.
 * Two places that agree as well as each other, or a place that agrees less
 * than half, give no place: the start of the note is better than a wrong one.
 */
import { foldText, type ExcerptPart } from '@tidynotebook/core';

/** One place of a note, as the text of its excerpt. */
export type SearchPlace = {
  readonly before: string;
  readonly marked: string;
  readonly after: string;
};

export type FoundRange = { readonly from: number; readonly to: number };

/** The place that an excerpt marks first, or `null` when it marks nothing. */
export function placeOfExcerpt(
  excerpt: readonly ExcerptPart[],
): SearchPlace | null {
  const at = excerpt.findIndex((part) => part.marked);
  const marked = excerpt[at];
  if (marked === undefined) return null;
  const textOf = (parts: readonly ExcerptPart[]): string =>
    parts.map((part) => part.text).join('');
  return {
    before: textOf(excerpt.slice(0, at)),
    marked: marked.text,
    after: textOf(excerpt.slice(at + 1)),
  };
}

/** Reads a place from the state of a history entry, which can hold anything. */
export function placeOfState(state: unknown): SearchPlace | null {
  if (typeof state !== 'object' || state === null) return null;
  if (!('searchPlace' in state)) return null;
  const place = state.searchPlace;
  if (typeof place !== 'object' || place === null) return null;
  if (!('before' in place && 'marked' in place && 'after' in place))
    return null;
  const { before, marked, after } = place;
  return typeof before === 'string' &&
    typeof marked === 'string' &&
    typeof after === 'string'
    ? { before, marked, after }
    : null;
}

type Word = FoundRange & { readonly text: string };

const wordsIn = (text: string): readonly Word[] =>
  Array.from(text.matchAll(/[\p{L}\p{N}\p{M}]+/gu), ({ 0: word, index }) => ({
    text: foldText(word),
    from: index,
    to: index + word.length,
  }));

/** Code, which a reader sees as it is written. */
const code =
  /^[ \t>]*(?<fence>`{3,}(?!`)|~{3,}(?!~))[\s\S]*?(?:\n[ \t>]*\k<fence>|(?![\s\S]))|`[^`\n]+`/;
/** The parts of a source that no reader sees. */
const hidden = [
  // Front matter.
  /(?<![\s\S])---[ \t]*\n[\s\S]*?\n---[ \t]*$/,
  // The address and the title of a link or an image.
  /(?<=\])\((?:<[^<>\n]*>|\([^()\n]*\)|[^()<\n])*\)/,
  // A link definition, but not a footnote.
  /^ {0,3}\[(?!\^)[^\]\n]+\]:.*$/,
  /<!--(?:(?!<!--)[\s\S])*?-->/,
  // An HTML tag, but not an address in angle brackets.
  /<\/?[a-z][a-z\d-]*(?:\s[^<>]*)?\/?>/,
];
const codeOrHidden = new RegExp(
  `(?<code>${code.source})|${hidden.map(({ source }) => source).join('|')}`,
  'gim',
);

/** The source with spaces in place of what no reader sees. */
const shownOf = (source: string): string =>
  source.replace(codeOrHidden, (text: string, shown: string | undefined) =>
    shown === undefined ? ' '.repeat(text.length) : text,
  );

/** How many words on each side decide between two places. */
const sideWords = 12;
/** How many words of the source, such as an address, can stand between. */
const mostSkipped = 8;

/** How well the words from one place on, in one direction, agree. */
function agreement(
  source: readonly Word[],
  from: number,
  wanted: readonly Word[],
  start: number,
  step: 1 | -1,
): number {
  let score = 0;
  let at = from;
  for (let count = 0; count < sideWords; count += 1) {
    const word = wanted[start + count * step];
    if (word === undefined) break;
    for (let skipped = 0; skipped <= mostSkipped; skipped += 1) {
      const place = at + skipped * step;
      if (source[place]?.text !== word.text) continue;
      score += 1 - skipped / (2 * mostSkipped);
      at = place + step;
      break;
    }
  }
  return score;
}

/**
 * The one candidate that agrees best, or `null` when that is not sure. It
 * reads the candidates in their order.
 */
function surestOf(
  candidates: readonly number[],
  scoreOf: (candidate: number) => number,
  possible: number,
): number | null {
  let best: number | null = null;
  let most = -1;
  let tied = false;
  for (const candidate of candidates) {
    const score = scoreOf(candidate);
    if (score < most) continue;
    tied = score === most;
    most = score;
    best = candidate;
  }
  return tied || most < possible / 2 ? null : best;
}

/** Finds a place that holds no word, such as `→`, by its text. */
function findSymbol(
  shown: string,
  words: readonly Word[],
  { before, marked, after }: SearchPlace,
): FoundRange | null {
  const wanted = wordsIn(`${before} ${after}`);
  const next = wordsIn(before).length;
  const places = marked === '' ? [] : placesOf(shown, marked);
  let at = 0;
  const from = surestOf(
    places,
    (place) => {
      while ((words[at]?.from ?? place) < place) at += 1;
      return (
        agreement(words, at - 1, wanted, next - 1, -1) +
        agreement(words, at, wanted, next, 1)
      );
    },
    Math.min(sideWords, next) + Math.min(sideWords, wanted.length - next),
  );
  return from === null ? null : { from, to: from + marked.length };
}

function placesOf(text: string, part: string): readonly number[] {
  const places: number[] = [];
  for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + 1))
    places.push(at);
  return places;
}

/**
 * Finds the place in the source of the note, or `null` when it is gone or
 * when another place can be meant as well.
 */
export function findPlace(
  source: string,
  place: SearchPlace,
): FoundRange | null {
  const { before, marked, after } = place;
  const shown = shownOf(source);
  const words = wordsIn(shown);
  const wanted = wordsIn(before + marked + after);
  const start = before.length;
  const end = start + marked.length;
  const first = wanted.findIndex((word) => word.to > start);
  const target = wanted[first];
  if (target === undefined || target.from >= end)
    return findSymbol(shown, words, place);
  const last = wanted.findLastIndex((word) => word.from < end);
  const best = surestOf(
    words.flatMap((word, at) => (word.text === target.text ? [at] : [])),
    (at) =>
      agreement(words, at - 1, wanted, first - 1, -1) +
      agreement(words, at + 1, wanted, first + 1, 1),
    Math.min(sideWords, first) + Math.min(sideWords, wanted.length - first - 1),
  );
  const found = best === null ? undefined : words[best];
  if (best === null || found === undefined) return null;
  const lastWord = wanted[last];
  const foundLast = words[best + last - first];
  const from = found.from + Math.max(0, start - target.from);
  // Marks that stand together in the excerpt can stand apart in the source.
  if (lastWord === undefined || foundLast?.text !== lastWord.text)
    return { from, to: found.to };
  return { from, to: foundLast.to - Math.max(0, lastWord.to - end) };
}
