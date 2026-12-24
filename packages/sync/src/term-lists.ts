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

/** A shorter word is searched at the start of a word only. */
const insideLength = 3;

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
  /** Keeps only the places of `moved`, each at its new place. */
  readonly move: (moved: ReadonlyMap<number, number>) => void;
};

const noPostings = (): Postings => ({
  names: [],
  inTitle: [],
  bodies: [],
  counts: [],
});

const notesOf = (postings: Postings): number =>
  postings.names.length + postings.bodies.length;

/** Copies one list to its new places, with the fact beside each place. */
function moveList(
  places: readonly number[],
  facts: readonly number[],
  moved: ReadonlyMap<number, number>,
  toPlaces: number[],
  toFacts: number[],
): void {
  for (const [at, place] of places.entries()) {
    const to = moved.get(place);
    if (to === undefined) continue;
    toPlaces.push(to);
    toFacts.push(facts[at] ?? 0);
  }
}

export function createTermLists(): TermLists {
  let terms = new Map<string, Postings>();

  const postingsOf = (term: string): Postings => {
    let postings = terms.get(term);
    if (postings === undefined) {
      postings = noPostings();
      terms.set(term, postings);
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
      const inside = term.length >= insideLength;
      for (const [word, postings] of terms) {
        if (word.length <= term.length) continue;
        if (word.startsWith(term))
          found.push({
            postings,
            weight: 0.6 + (0.3 * term.length) / word.length,
          });
        else if (inside && word.includes(term))
          found.push({ postings, weight: insideWeight });
      }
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

    move: (moved) => {
      const next = new Map<string, Postings>();
      for (const [term, old] of terms) {
        const kept = noPostings();
        moveList(old.names, old.inTitle, moved, kept.names, kept.inTitle);
        moveList(old.bodies, old.counts, moved, kept.bodies, kept.counts);
        if (notesOf(kept) > 0) next.set(term, kept);
      }
      terms = next;
    },
  };
}
