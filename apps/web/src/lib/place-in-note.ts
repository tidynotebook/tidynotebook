/**
 * The way from a search result to its place in the note.
 *
 * An excerpt comes from the text that a reader sees, and the editor holds the
 * Markdown source, so an offset of one means nothing in the other. The words
 * are the same in both. The place is the one whose words around it agree best
 * with the words of the excerpt, also when links or marks stand between them.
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

/** Finds a place that holds no word, such as `→`, by its text alone. */
function rangeOfText(source: string, marked: string): FoundRange | null {
  const from = marked === '' ? -1 : source.indexOf(marked);
  return from < 0 ? null : { from, to: from + marked.length };
}

/** Finds the place in the source of the note, or `null` when it is gone. */
export function findPlace(
  source: string,
  { before, marked, after }: SearchPlace,
): FoundRange | null {
  const wanted = wordsIn(before + marked + after);
  const start = before.length;
  const end = start + marked.length;
  const first = wanted.findIndex((word) => word.to > start);
  const target = wanted[first];
  if (target === undefined || target.from >= end)
    return rangeOfText(source, marked);
  const last = wanted.findLastIndex((word) => word.from < end);
  const words = wordsIn(source);
  let best: number | null = null;
  let most = -1;
  for (const [at, word] of words.entries()) {
    if (word.text !== target.text) continue;
    const score =
      agreement(words, at - 1, wanted, first - 1, -1) +
      agreement(words, at + 1, wanted, first + 1, 1);
    if (score > most) {
      most = score;
      best = at;
    }
  }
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
