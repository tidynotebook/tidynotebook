/**
 * The order of the notes that match a query.
 *
 * A note whose name holds every part of the query comes first. The other
 * notes follow by a score: a rare word counts more than a common one, a word
 * of a heading more than a word of the text, a whole word more than a part of
 * one, and words side by side more than words apart.
 */
import {
  foldText,
  nameScore,
  signalBoost,
  type NameWords,
  type NoteSignals,
  type QueryPart,
} from '@tidynotebook/core';
import type { Meaning, TermLists } from './term-lists.ts';

/** One note as the ranking reads it. */
export type RankedNote = {
  readonly fileId: string;
  readonly path: string;
  readonly name: NameWords;
  /** The folded text and its count of words, after the parse of the note. */
  readonly body: { readonly folded: string; readonly length: number } | null;
  readonly live: boolean;
};

const titleWeight = 5;
const folderWeight = 1.5;
const headingWeight = 2.5;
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
  notes: readonly RankedNote[],
  averageLength: number,
): Float32Array {
  const names = new Float32Array(notes.length);
  const bodies = new Float32Array(notes.length);
  for (const { postings, weight } of meanings) {
    for (let at = 0; at < postings.names.length; at += 1) {
      const place = postings.names[at] ?? 0;
      const value =
        weight * (postings.inTitle[at] === 1 ? titleWeight : folderWeight);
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
function termsOf(parts: readonly QueryPart[]): ReadonlyMap<string, boolean> {
  const terms = new Map<string, boolean>();
  for (const part of parts)
    for (const [at, term] of part.terms.entries())
      terms.set(term, (terms.get(term) ?? true) && at < part.terms.length - 1);
  return terms;
}

/** The score of each note that holds every term, by its place. */
function scoresOf(
  parts: readonly QueryPart[],
  lists: TermLists,
  notes: readonly RankedNote[],
  size: { readonly notes: number; readonly averageLength: number },
): ReadonlyMap<number, number> {
  let scores: Map<number, number> | null = null;
  for (const [term, whole] of termsOf(parts)) {
    const values = valuesOf(
      lists.meanings(term, whole),
      notes,
      size.averageLength,
    );
    let holding = 0;
    for (let place = 0; place < values.length; place += 1)
      if ((values[place] ?? 0) > 0 && notes[place]?.live === true) holding += 1;
    const rarity = Math.log(1 + size.notes / Math.max(1, holding));
    const next = new Map<number, number>();
    const places: Iterable<number> = scores?.keys() ?? notes.keys();
    for (const place of places) {
      const value = values[place] ?? 0;
      if (value > 0 && notes[place]?.live === true)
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

/** The best `limit` notes for a query, in order. */
export function rankMatches<Note extends RankedNote>(
  query: string,
  parts: readonly QueryPart[],
  source: {
    readonly lists: TermLists;
    readonly notes: readonly Note[];
    readonly size: { readonly notes: number; readonly averageLength: number };
    readonly signals: ReadonlyMap<string, NoteSignals>;
    readonly now: number;
  },
  limit: number,
): readonly Note[] {
  const { lists, notes, size, signals, now } = source;
  const phrases = parts.filter((part) => part.exact);
  const holdsPhrases = (note: Note): boolean =>
    phrases.every(
      ({ text }) =>
        note.name.text.includes(text) ||
        note.body?.folded.includes(text) === true,
    );
  const found: Found<Note>[] = [];
  for (const [place, score] of scoresOf(parts, lists, notes, size)) {
    const note = notes[place];
    if (note === undefined || !holdsPhrases(note)) continue;
    const name = nameScore(parts, note.name);
    found.push({
      note,
      named: name !== null,
      score: (name ?? score) * signalBoost(signals.get(note.fileId), now),
    });
  }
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
