/**
 * The part of a note that a search result shows.
 *
 * The search compares folded text, and a fold can change the length of a
 * text, such as `ß` to `ss`. The excerpt is cut from the text that a reader
 * sees, so each place of the folded text is brought back to its place there.
 */
import type { ExcerptPart } from './service.ts';
import { typingErrors } from './typing-errors.ts';
import { foldText, isPreferred, wordsOf, type QueryPart } from './words.ts';

/** How much text an excerpt shows, and how much of it sits before the match. */
const excerptLength = 240;
const excerptLead = 60;
/** An excerpt in a list of many places of one note is shorter. */
const listExcerptLength = 160;

/** The most places that one excerpt compares. */
const mostPlaces = 400;

/** One place of a query part in a folded text. */
type Place = {
  readonly from: number;
  readonly to: number;
  readonly part: number;
};

/** The places of the parts of a query in a folded text, in order. */
function placesOf(
  folded: string,
  parts: readonly QueryPart[],
): readonly Place[] {
  const places: Place[] = [];
  const asTyped = parts.filter(
    (part) => isPreferred(part) && folded.includes(part.text),
  );
  for (const [part, { text, terms, exact }] of parts.entries()) {
    // The `c` of `c++` marks nothing by itself when the note holds `c++`.
    if (terms.length > 0 && asTyped.some((typed) => typed.text.includes(text)))
      continue;
    const found = placesOfText(
      folded,
      !exact && terms.length === 1 && folded.includes("'")
        ? withApostrophe(text)
        : text,
      part,
    );
    places.push(...found);
    if (found.length > 0 || terms.length === 0) continue;
    const words = new Set(wordsOf(folded).map((word) => word.text));
    for (const { word } of typingErrors(text, words))
      places.push(...placesOfText(folded, word, part));
  }
  return places.sort((left, right) => left.from - right.from);
}

/** Finds a word such as `its` also in a text that has `it's`. */
const withApostrophe = (word: string): RegExp =>
  new RegExp(
    Array.from(word, (letter) =>
      letter.replace(/[\\^$.*+?()[\]{}|/]/, String.raw`\$&`),
    ).join("'?"),
    'gu',
  );

function placesOfText(
  folded: string,
  text: string | RegExp,
  part: number,
): readonly Place[] {
  const places: Place[] = [];
  if (typeof text === 'string') {
    let at = folded.indexOf(text);
    while (at >= 0 && places.length < mostPlaces) {
      places.push({ from: at, to: at + text.length, part });
      at = folded.indexOf(text, at + text.length);
    }
  } else
    for (const { index, 0: found } of folded.matchAll(text)) {
      if (places.length === mostPlaces) break;
      places.push({ from: index, to: index + found.length, part });
    }
  // A place at the start of a word is what the person typed. A place inside
  // another word counts only when no word starts so.
  const starts = places.filter(
    ({ from }) => from === 0 || !/[\p{L}\p{N}]/u.test(folded[from - 1] ?? ''),
  );
  return starts.length > 0 ? starts : places;
}

/** The place from which the excerpt shows the most parts of the query. */
function bestPlace(places: readonly Place[]): number | undefined {
  let best: number | undefined;
  let most = 0;
  for (const [at, place] of places.entries()) {
    const seen = new Set<number>();
    for (let next = at; next < places.length; next += 1) {
      const other = places[next];
      if (
        other === undefined ||
        other.to > place.from + excerptLength - excerptLead
      )
        break;
      seen.add(other.part);
    }
    if (seen.size > most) {
      most = seen.size;
      best = place.from;
    }
  }
  return best;
}

const foldedLengths = new Map<string, number>();

/** The length of one character after a fold. */
function foldedLength(character: string): number {
  if (character.length === 1 && character.charCodeAt(0) < 128) return 1;
  let length = foldedLengths.get(character);
  if (length === undefined) {
    length = foldText(character).length;
    if (foldedLengths.size > 4_096) foldedLengths.clear();
    foldedLengths.set(character, length);
  }
  return length;
}

/** Brings rising places of a folded text back to the text itself. */
function placesInText(
  text: string,
  foldedText: string,
  targets: readonly number[],
): readonly number[] {
  if (text.length === foldedText.length && text.toLowerCase() === foldedText)
    return targets;
  const found: number[] = [];
  let at = 0;
  let folded = 0;
  for (const target of targets) {
    while (folded < target && at < text.length) {
      const character = String.fromCodePoint(text.codePointAt(at) ?? 0);
      folded += foldedLength(character);
      at += character.length;
    }
    found.push(at);
  }
  return found;
}

/** Where the excerpt of a place starts, with some text before the place. */
function startBefore(folded: string, place: number): number {
  const from = Math.max(0, place - excerptLead);
  if (from === 0) return 0;
  // The excerpt starts with a whole word when one starts before the match.
  const space = folded.indexOf(' ', from);
  return space >= 0 && space < place ? space + 1 : from;
}

/** The text between two places of the folded text, with every match marked. */
function excerptBetween(
  text: string,
  folded: string,
  places: readonly Place[],
  from: number,
  to: number,
): readonly ExcerptPart[] {
  const marks: [number, number][] = [];
  for (const place of places) {
    if (place.from < from || place.from >= to) continue;
    const last = marks.at(-1);
    const end = Math.min(place.to, to);
    if (
      last !== undefined &&
      (place.from <= last[1] ||
        /^[^\p{L}\p{N}\s]{1,3}$/u.test(folded.slice(last[1], place.from)))
    )
      last[1] = Math.max(last[1], end);
    else marks.push([place.from, end]);
  }
  const [start = 0, ...rest] = placesInText(text, folded, [
    from,
    ...marks.flat(),
    to,
  ]);
  const end = rest.pop() ?? text.length;
  const shown: ExcerptPart[] = [];
  if (start > 0) shown.push({ text: '...', marked: false });
  let at = start;
  for (let mark = 0; mark < rest.length; mark += 2) {
    const markFrom = rest[mark] ?? at;
    const markTo = rest[mark + 1] ?? markFrom;
    if (markFrom > at)
      shown.push({ text: text.slice(at, markFrom), marked: false });
    if (markTo > markFrom)
      shown.push({ text: text.slice(markFrom, markTo), marked: true });
    at = Math.max(at, markTo);
  }
  if (at < end) shown.push({ text: text.slice(at, end), marked: false });
  if (end < text.length) shown.push({ text: '...', marked: false });
  return shown;
}

/** An excerpt around the best place of a note, with every match marked. */
export function excerptOf(
  text: string,
  folded: string,
  parts: readonly QueryPart[],
): readonly ExcerptPart[] {
  const places = placesOf(folded, parts);
  const best = bestPlace(places);
  const from = best === undefined ? 0 : startBefore(folded, best);
  const to = Math.min(folded.length, from + excerptLength);
  return excerptBetween(text, folded, places, from, to);
}

/** The places of one note, as a list of excerpts in the order of the note. */
export type NoteExcerpts = {
  readonly excerpts: readonly (readonly ExcerptPart[])[];
  /** True when the note has more places than these excerpts show. */
  readonly more: boolean;
};

/** Every place of a note, up to `most` excerpts. No place shows two times. */
export function excerptsOf(
  text: string,
  folded: string,
  parts: readonly QueryPart[],
  most: number,
): NoteExcerpts {
  const places = placesOf(folded, parts);
  const excerpts: (readonly ExcerptPart[])[] = [];
  let end = 0;
  for (const place of places) {
    if (excerpts.length > 0 && place.from < end) continue;
    if (excerpts.length === most) return { excerpts, more: true };
    const from = Math.max(end, startBefore(folded, place.from));
    end = Math.min(folded.length, from + listExcerptLength);
    excerpts.push(excerptBetween(text, folded, places, from, end));
  }
  return { excerpts, more: false };
}
