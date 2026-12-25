/** The row that the words of one note give to `note_terms`. */
import {
  countTerms,
  folderTerms,
  foldText,
  noteTitle,
  termsIn,
} from '@tidynotebook/core';
import type { NoteContents } from '@tidynotebook/markdown';

/** The words of one note, in the form that a write of `note_terms` reads. */
export type NoteTerms = {
  readonly length: number;
  readonly holds: readonly string[];
  /** The text form of a `tsvector`. */
  readonly terms: string;
};

/**
 * The places that say what a term is. A place can hold one kind only, and
 * PostgreSQL has places up to 16,383, so the last two are for the name.
 */
export const titlePlace = 16_383;
export const folderPlace = 16_382;
const mostCount = 16_381;

/** The first places say how often a term is there up to this number. */
const countedPlaces = 4;

/**
 * A query has at most 256 characters, so it finds a longer word by its start.
 * PostgreSQL refuses a word of more than 2,046 bytes.
 */
export const longestTerm = 256;

/** PostgreSQL refuses a vector of 1,048,576 bytes. */
export const mostVectorBytes = 1_000_000;

/** The most bytes that a term needs in a vector beside its text. */
const entryBytes = 4;
const placeBytes = 2;

/**
 * The places of a term that is `count` times in a text: 1, 2, 3 and 4, and the
 * count itself. The last place is then the count, and more places give a
 * higher rank in PostgreSQL.
 */
function placesOf(count: number): readonly number[] {
  const most = Math.min(Math.abs(count), mostCount);
  const first = Math.min(most, countedPlaces);
  const places = Array.from({ length: first }, (_, at) => at + 1);
  return most > first ? [...places, most] : places;
}

function shortened(term: string): string {
  if (term.length <= longestTerm) return term;
  const cut = term.slice(0, longestTerm);
  return cut.isWellFormed() ? cut : cut.slice(0, -1);
}

/** A term as one word of a `tsvector` or of a `tsquery`. */
export const quoted = (term: string): string =>
  `'${term.replace(/['\\]/g, '$&$&')}'`;

/**
 * The words of a note as a device counts them. The weight of a place is A for
 * the title, B for a folder, C for a word of a heading and D for the text.
 *
 * A note with more different words than a vector can hold keeps the words of
 * its name and the first words of its text.
 */
export function noteTerms(
  path: string,
  text: string,
  headings: readonly string[],
  holds: readonly string[],
): NoteTerms {
  const { counts, length } = countTerms(
    foldText(text.normalize('NFC')),
    headings,
  );
  const places = new Map<string, string[]>();
  let bytes = 0;
  const add = (term: string, found: readonly string[]): void => {
    const word = shortened(term);
    const known = places.get(word);
    if (known === undefined) bytes += Buffer.byteLength(word) + entryBytes;
    bytes += placeBytes * found.length;
    if (bytes > mostVectorBytes) return;
    places.set(word, [...(known ?? []), ...found]);
  };
  const title = new Set(termsIn(noteTitle(path)).map(shortened));
  for (const term of title) add(term, [`${String(titlePlace)}A`]);
  for (const term of new Set(folderTerms(path).map(shortened)))
    if (!title.has(term)) add(term, [`${String(folderPlace)}B`]);
  for (const [term, count] of counts) {
    if (bytes > mostVectorBytes) break;
    add(
      term,
      placesOf(count).map((place) => `${String(place)}${count < 0 ? 'C' : ''}`),
    );
  }
  return {
    length,
    holds,
    terms: Array.from(
      places,
      ([word, found]) => `${quoted(word)}:${found.join()}`,
    ).join(' '),
  };
}

/** What a note holds apart from its words, as the filters of a query ask. */
export function holdsOf(
  contents: NoteContents,
  tags: readonly unknown[],
): readonly string[] {
  return [
    contents.openTask ? ['open-task'] : [],
    contents.doneTask ? ['done-task'] : [],
    contents.link ? ['link'] : [],
    contents.image ? ['image'] : [],
    tags.length > 0 ? ['tag'] : [],
  ].flat();
}

/** Each list that `holdsOf` can give. */
export const holdsLists: readonly (readonly string[])[] = [
  'open-task',
  'done-task',
  'link',
  'image',
  'tag',
].reduce<readonly (readonly string[])[]>(
  (lists, fact) => lists.flatMap((list) => [list, [...list, fact]]),
  [[]],
);
