/**
 * The words that one word of a query can mean, and how sure each of them is.
 *
 * The device and the server keep their lists of words in different places, and
 * both weigh a word here.
 */
import { typingErrors } from './typing-errors.ts';

/** The notes that hold one term, as places in a list of notes. */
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
const twoLettersWeight = 0.002;
const oneErrorWeight = 0.2;
const twoErrorsWeight = 0.12;

/** A word that this many notes hold is read as it was typed. */
export const enoughNotes = 3;

/**
 * What a word counts inside another word, or 0 when it is too short.
 *
 * Two Latin letters are inside a large part of all words, so such a note
 * comes after the notes with a word that starts so. One Hangul syllable
 * already has a meaning, and Korean joins words with no space.
 */
export function insideWeightOf(term: string): number {
  if (/\p{Script=Hangul}/u.test(term)) return insideWeight;
  if (term.length < 2) return 0;
  return /^[a-z]{2}$/.test(term) ? twoLettersWeight : insideWeight;
}

/** Says how sure a word of a note is what a person means, or 0. */
export function wordWeights(term: string): (word: string) => number {
  const inside = insideWeightOf(term);
  return (word) => {
    if (word.length <= term.length) return word === term ? 1 : 0;
    if (word.startsWith(term)) return 0.6 + (0.3 * term.length) / word.length;
    return inside > 0 && word.includes(term) ? inside : 0;
  };
}

/** The words that a person can have meant with a typing error. */
export const mistypedWords = (
  term: string,
  words: Iterable<string>,
): readonly { readonly word: string; readonly weight: number }[] =>
  typingErrors(term, words).map(({ word, edits }) => ({
    word,
    weight: edits === 1 ? oneErrorWeight : twoErrorsWeight,
  }));
