/**
 * The order of the notes that match a query.
 *
 * A note whose name holds every part of the query comes first. The other
 * notes follow by a score: a rare word counts more than a common one, a word
 * of a heading more than a word of the text, a whole word more than a part of
 * one, and words side by side more than words apart. For a text with a symbol,
 * such as `c++`, only the notes that hold it as typed count, when there is one.
 */
import type { Meaning } from './meanings.ts';
import { signalBoost, type NoteSignals } from './signals.ts';
import {
  foldText,
  isPreferred,
  nameScore,
  type NameWords,
  type QueryPart,
} from './words.ts';

/** The words of the notes, as the ranking reads them. */
export type WordLists = {
  /**
   * The words that one word of a query can mean. With `whole`, only the word
   * itself.
   */
  readonly meanings: (term: string, whole: boolean) => readonly Meaning[];
  /**
   * How many notes hold one of these words, for lists of a part of the notes.
   */
  readonly holding?: (term: string) => number;
};

/** One note as the ranking reads it. */
export type RankedNote = {
  readonly fileId: string;
  readonly path: string;
  /** The folded path, for a text that no word list holds. */
  readonly foldedPath: string;
  readonly name: NameWords;
  /** The folded text and its count of words, after the parse of the note. */
  readonly body: { readonly folded: string; readonly length: number } | null;
};

const titleWeight = 5;
const folderWeight = 1.5;
const headingWeight = 2.5;
/** A word counts more in a short name than in a long one. */
const shortName = (name: NameWords | undefined): number =>
  0.75 + 0.5 / Math.max(1, name?.terms.length ?? 1);
/** What each further word side by side adds, up to three of them. */
const sideBySideWeight = 0.75;

/** How many of the best notes are read again for words side by side. */
const readAgain = 200;

type Found<Note> = {
  readonly note: Note;
  readonly named: boolean;
  score: number;
};

/** The best value of one query word for each note. */
function valuesOf(
  meanings: readonly Meaning[],
  notes: readonly (RankedNote | undefined)[],
  averageLength: number,
): Float32Array {
  const names = new Float32Array(notes.length);
  const bodies = new Float32Array(notes.length);
  for (const { postings, weight } of meanings) {
    for (let at = 0; at < postings.names.length; at += 1) {
      const place = postings.names[at] ?? 0;
      const value =
        weight *
        (postings.inTitle[at] === 1
          ? titleWeight * shortName(notes[place]?.name)
          : folderWeight);
      if (value > (names[place] ?? 0)) names[place] = value;
    }
    for (let at = 0; at < postings.bodies.length; at += 1) {
      const place = postings.bodies[at] ?? 0;
      const signed = postings.counts[at] ?? 0;
      const count = Math.abs(signed);
      const length = (notes[place]?.body?.length ?? 0) / averageLength;
      const value =
        weight *
        (count / (count + 0.4 + 0.8 * length) +
          (signed < 0 ? headingWeight : 0));
      if (value > (bodies[place] ?? 0)) bodies[place] = value;
    }
  }
  for (let place = 0; place < names.length; place += 1)
    names[place] = (names[place] ?? 0) + (bodies[place] ?? 0);
  return names;
}

/** Each term of a query, and true when only the whole word matches it. */
export function queryTerms(
  parts: readonly QueryPart[],
): ReadonlyMap<string, boolean> {
  const terms = new Map<string, boolean>();
  for (const part of parts)
    for (const [at, term] of part.terms.entries())
      terms.set(term, (terms.get(term) ?? true) && at < part.terms.length - 1);
  return terms;
}

/** The score of each note that holds every term, by its place. */
function scoresOf(
  parts: readonly QueryPart[],
  lists: WordLists,
  notes: readonly (RankedNote | undefined)[],
  size: { readonly notes: number; readonly averageLength: number },
): ReadonlyMap<number, number> {
  let scores: Map<number, number> | null = null;
  for (const [term, whole] of queryTerms(parts)) {
    const values = valuesOf(
      lists.meanings(term, whole),
      notes,
      size.averageLength,
    );
    let holding = lists.holding?.(term) ?? 0;
    if (lists.holding === undefined)
      for (let place = 0; place < values.length; place += 1)
        if ((values[place] ?? 0) > 0 && notes[place] !== undefined)
          holding += 1;
    const rarity = Math.log(1 + size.notes / Math.max(1, holding));
    const next = new Map<number, number>();
    const places: Iterable<number> = scores?.keys() ?? notes.keys();
    for (const place of places) {
      const value = values[place] ?? 0;
      if (value > 0 && notes[place] !== undefined)
        next.set(place, (scores?.get(place) ?? 0) + rarity * value);
    }
    scores = next;
  }
  return scores ?? new Map();
}

function inOrder<Note extends RankedNote>(
  left: Found<Note>,
  right: Found<Note>,
): number {
  return (
    Number(right.named) - Number(left.named) ||
    right.score - left.score ||
    (left.note.path < right.note.path ? -1 : 1)
  );
}

/** The score of a note that holds the texts of a query but not as words. */
const textScore = 0.01;

/**
 * The score of each note that can answer a query, by its place.
 *
 * The lists hold words alone. A query with a symbol, or one that no word
 * answers, also reads the texts, so a note that holds it as typed is found.
 */
function candidates(
  parts: readonly QueryPart[],
  lists: WordLists,
  notes: readonly (RankedNote | undefined)[],
  size: { readonly notes: number; readonly averageLength: number },
): ReadonlyMap<number, number> {
  const scores = new Map(scoresOf(parts, lists, notes, size));
  if (scores.size > 0 && parts.every((part) => part.terms.length > 0))
    return scores;
  for (const [place, note] of notes.entries())
    if (
      note !== undefined &&
      !scores.has(place) &&
      parts.every(({ text }) => holdsText(note, text))
    )
      scores.set(place, textScore);
  return scores;
}

/** Whether the path or the body of a note holds a folded text. */
export const holdsText = (note: RankedNote, text: string): boolean =>
  note.foldedPath.includes(text) || note.body?.folded.includes(text) === true;

/** The best `limit` notes for a query, in order. */
export function rankMatches<Note extends RankedNote>(
  query: string,
  parts: readonly QueryPart[],
  source: {
    readonly lists: WordLists;
    readonly notes: readonly (Note | undefined)[];
    readonly size: { readonly notes: number; readonly averageLength: number };
    readonly signals: ReadonlyMap<string, NoteSignals>;
    readonly now: number;
    /** Whether a note passes the filters of the query. */
    readonly passes: (note: Note) => boolean;
  },
  limit: number,
): readonly Note[] {
  const { lists, notes, size, signals, now, passes } = source;
  const phrases = parts.filter((part) => part.exact);
  const matching: Found<Note>[] = [];
  for (const [place, score] of candidates(parts, lists, notes, size)) {
    const note = notes[place];
    if (note === undefined || !passes(note)) continue;
    if (!phrases.every(({ text }) => holdsText(note, text))) continue;
    const name = nameScore(parts, note.name);
    matching.push({
      note,
      named: name !== null,
      score: (name ?? score) * signalBoost(signals.get(note.fileId), now),
    });
  }
  const preferred = parts.filter(isPreferred);
  const asTyped = matching.filter(({ note }) =>
    preferred.every(({ text }) => holdsText(note, text)),
  );
  const found = asTyped.length > 0 ? asTyped : matching;
  found.sort(inOrder);
  const best = found.slice(0, Math.max(limit, readAgain));
  if (parts.length > 1) {
    const together = foldText(query).replace(/\s+/g, ' ').trim();
    const factor = 1 + sideBySideWeight * Math.min(3, parts.length - 1);
    for (const hit of best)
      if (!hit.named && hit.note.body?.folded.includes(together) === true)
        hit.score *= factor;
    best.sort(inOrder);
  }
  return best.slice(0, limit).map(({ note }) => note);
}
