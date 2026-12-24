/** The lists of a search index: for each word, the notes that hold it. */
import { typingErrors } from './typing-errors.ts';

/** The notes that hold one term, as places in the list of entries. */
export type Postings = {
  readonly names: number[];
  /** 1 for the name itself and 0 for a folder. */
  readonly inTitle: number[];
  readonly bodies: number[];
  /** How often the text holds the term. A negative count is in a heading. */
  readonly counts: number[];
};

/** The notes of one word that a query can mean, and how sure the word is. */
export type Meaning = {
  readonly postings: Postings;
  readonly weight: number;
};

const insideWeight = 0.45;
const oneErrorWeight = 0.2;
const twoErrorsWeight = 0.12;

/** A word that this many notes hold is read as it was typed. */
const enoughNotes = 3;

/**
 * How short a word can be to be searched inside other words too.
 *
 * Two Latin letters are inside a large part of all words, so they count at
 * the start of a word only, until no word starts so. One Hangul syllable
 * already has a meaning, and Korean joins words with no space.
 */
function insideLength(term: string): number {
  if (/\p{Script=Hangul}/u.test(term)) return 1;
  return /^[a-z]+$/.test(term) ? 3 : 2;
}

/**
 * A copy of a word that shares no memory with the text it was cut from. The
 * engine keeps a whole text for as long as a cut of it lives.
 */
const ownCopy = (word: string): string => Array.from(word).join('');

export type TermLists = {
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
  /**
   * The words that one word of a query can mean. With `whole`, only the word
   * itself.
   */
  readonly meanings: (term: string, whole: boolean) => readonly Meaning[];
  /** Removes one place from the lists of its terms. */
  readonly remove: (place: number, terms: ReadonlySet<string>) => void;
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
      const isLong = term.length >= insideLength(term);
      const inside: Meaning[] = [];
      for (const [word, postings] of terms) {
        if (word.length <= term.length) continue;
        if (word.startsWith(term))
          found.push({
            postings,
            weight: 0.6 + (0.3 * term.length) / word.length,
          });
        else if ((isLong || found.length === 0) && word.includes(term))
          inside.push({ postings, weight: insideWeight });
      }
      if (isLong || found.length === 0)
        for (const meaning of inside) found.push(meaning);
      let notes = 0;
      for (const { postings } of found) notes += notesOf(postings);
      if (notes >= enoughNotes) return found;
      for (const { word, edits } of typingErrors(term, terms.keys())) {
        const postings = terms.get(word);
        if (postings !== undefined)
          found.push({
            postings,
            weight: edits === 1 ? oneErrorWeight : twoErrorsWeight,
          });
      }
      return found;
    },

    remove: (place, known) => {
      for (const term of known) {
        const postings = terms.get(term);
        if (postings === undefined) continue;
        removeFrom(postings.names, postings.inTitle, place);
        removeFrom(postings.bodies, postings.counts, place);
        if (notesOf(postings) === 0) terms.delete(term);
      }
    },
  };
}
