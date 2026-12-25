/** The lists of a search index: for each word, the notes that hold it. */
import {
  enoughNotes,
  mistypedWords,
  wordWeights,
  type Meaning,
  type Postings,
  type WordLists,
} from '@tidynotebook/core';

/**
 * A copy of a word that shares no memory with the text it was cut from. The
 * engine keeps a whole text for as long as a cut of it lives.
 */
const ownCopy = (word: string): string => Array.from(word).join('');

export type TermLists = Pick<WordLists, 'meanings'> & {
  readonly addName: (
    place: number,
    title: ReadonlySet<string>,
    folder: ReadonlySet<string>,
  ) => void;
  /** Adds the terms of a text with their counts, as {@link Postings}. */
  readonly addBody: (
    place: number,
    counts: ReadonlyMap<string, number>,
  ) => void;
  /** Removes the name of one place from the lists of its terms. */
  readonly removeName: (place: number, terms: Iterable<string>) => void;
  /** Removes the text of one place from the lists of its terms. */
  readonly removeBody: (place: number, terms: Iterable<string>) => void;
};

const noPostings = (): Postings => ({
  names: [],
  inTitle: [],
  bodies: [],
  counts: [],
});

const notesOf = (postings: Postings): number =>
  postings.names.length + postings.bodies.length;

/** Removes one place from a list, with the fact beside it. */
function removeFrom(places: number[], facts: number[], place: number): void {
  const at = places.lastIndexOf(place);
  if (at < 0) return;
  places.splice(at, 1);
  facts.splice(at, 1);
}

export function createTermLists(): TermLists {
  const terms = new Map<string, Postings>();

  const postingsOf = (term: string): Postings => {
    let postings = terms.get(term);
    if (postings === undefined) {
      postings = noPostings();
      terms.set(ownCopy(term), postings);
    }
    return postings;
  };

  return {
    addName: (place, title, folder) => {
      for (const term of title) {
        const postings = postingsOf(term);
        postings.names.push(place);
        postings.inTitle.push(1);
      }
      for (const term of folder) {
        if (title.has(term)) continue;
        const postings = postingsOf(term);
        postings.names.push(place);
        postings.inTitle.push(0);
      }
    },

    addBody: (place, counts) => {
      for (const [term, count] of counts) {
        const postings = postingsOf(term);
        postings.bodies.push(place);
        postings.counts.push(count);
      }
    },

    meanings: (term, whole) => {
      const found: Meaning[] = [];
      const same = terms.get(term);
      if (same !== undefined) found.push({ postings: same, weight: 1 });
      if (whole) return found;
      const weightOf = wordWeights(term);
      for (const [word, postings] of terms) {
        if (word.length <= term.length) continue;
        const weight = weightOf(word);
        if (weight > 0) found.push({ postings, weight });
      }
      let notes = 0;
      for (const { postings } of found) notes += notesOf(postings);
      if (notes >= enoughNotes) return found;
      for (const { word, weight } of mistypedWords(term, terms.keys())) {
        const postings = terms.get(word);
        if (postings !== undefined) found.push({ postings, weight });
      }
      return found;
    },

    removeName: (place, known) => {
      for (const term of known) {
        const postings = terms.get(term);
        if (postings === undefined) continue;
        removeFrom(postings.names, postings.inTitle, place);
        if (notesOf(postings) === 0) terms.delete(term);
      }
    },

    removeBody: (place, known) => {
      for (const term of known) {
        const postings = terms.get(term);
        if (postings === undefined) continue;
        removeFrom(postings.bodies, postings.counts, place);
        if (notesOf(postings) === 0) terms.delete(term);
      }
    },
  };
}
