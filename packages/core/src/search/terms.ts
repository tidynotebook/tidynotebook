/** The terms that the indexes of the device and of the server keep of a note. */
import { foldText, indexTerms, wordsOf } from './words.ts';

/** The name of a note as a person sees it: its last segment, no `.md`. */
export function noteTitle(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name.endsWith('.md') ? name.slice(0, -'.md'.length) : name;
}

export const termsIn = (text: string): readonly string[] =>
  wordsOf(foldText(text)).flatMap(indexTerms);

export const folderTerms = (path: string): readonly string[] =>
  termsIn(path.slice(0, path.lastIndexOf('/') + 1));

/**
 * How often a folded text holds each term, and how many words it has. The
 * count of a term that is in a heading too is negative.
 */
export function countTerms(
  folded: string,
  headings: readonly string[],
): {
  readonly counts: ReadonlyMap<string, number>;
  readonly length: number;
} {
  const words = wordsOf(folded);
  const counts = new Map<string, number>();
  for (const word of words)
    for (const term of indexTerms(word))
      counts.set(term, (counts.get(term) ?? 0) + 1);
  for (const term of new Set(headings.flatMap(termsIn))) {
    const count = counts.get(term);
    if (count !== undefined) counts.set(term, -count);
  }
  return { counts, length: words.length };
}
