/**
 * What the palette lists before a query, and which actions answer one.
 *
 * It loads with the palette: the first screen needs none of it.
 */
import {
  nameWords,
  queryParts,
  typingErrors,
  type NameWords,
  type NoteSignals,
} from '@tidynotebook/core';
import type { PaletteAction, PaletteNote } from './palette-items.ts';

/**
 * The notes for a quick return: the last opened first, then the last changed.
 * The open note is left out, so Enter in a new palette goes to the note that
 * a person came from.
 */
export function recentNotes(
  notes: readonly PaletteNote[],
  signals: ReadonlyMap<string, NoteSignals>,
  openFileId: string | null,
  limit: number,
): readonly PaletteNote[] {
  return notes
    .filter((note) => note.fileId !== openFileId)
    .map((note) => {
      const known = signals.get(note.fileId);
      return {
        note,
        opened: known?.openedAt ?? 0,
        changed: known?.changedAt ?? 0,
      };
    })
    .sort(
      (left, right) =>
        right.opened - left.opened || right.changed - left.changed,
    )
    .slice(0, limit)
    .map(({ note }) => note);
}

type Words = {
  readonly label: NameWords;
  readonly keywords: NameWords;
  readonly careful: boolean;
};

/** One letter with a sign, such as `c++`, which is no start of a word. */
const signedLetter = /^[\p{L}\p{N}][^\p{L}\p{N}]+$/u;

/** How well the words of an action answer one word, or `null`. */
function wordScore(
  word: string,
  { label, keywords, careful }: Words,
): number | null {
  if (label.terms.includes(word)) return 4;
  if (label.terms.some((term) => term.startsWith(word))) return 3;
  if (keywords.terms.includes(word)) return 2;
  if (careful) return null;
  if (keywords.terms.some((term) => term.startsWith(word))) return 1.5;
  const inside = label.text.includes(word) || keywords.text.includes(word);
  return inside && (word.length > 2 || /[^a-z]/.test(word)) ? 1 : null;
}

/** The score of a word that can hold a typing error. */
function nearScore(word: string, words: Words): number | null {
  const same = wordScore(word, words);
  if (same !== null) return same;
  const known = [...words.label.terms, ...words.keywords.terms];
  return typingErrors(word, known).length > 0 ? 0.5 : null;
}

function sumOf(scores: readonly (number | null)[]): number | null {
  let sum = 0;
  for (const score of scores) {
    if (score === null) return null;
    sum += score;
  }
  return sum;
}

/** The actions that answer a query, the best first. */
export type RankedActions = {
  readonly actions: readonly PaletteAction[];
  /**
   * False when the actions are a guess: their initials, or a word with a
   * typing error. A guess must not come before a note, and Enter must not
   * run one that a person did not mark.
   */
  readonly sure: boolean;
};

/**
 * The actions that answer a query.
 *
 * Each word must be in the label or in the keywords of an action, in any
 * order. A word of the label counts more than a keyword, and a whole word
 * more than a part of one. When no action answers so, the initials of a
 * label, such as `nn` for New note, and words with a typing error count.
 */
export function rankActions(
  query: string,
  actions: readonly PaletteAction[],
): RankedActions {
  if (query.trim() === '') return { actions, sure: true };
  const typedParts = queryParts(query);
  const parts = typedParts
    .filter((part) => part.terms.length > 0)
    .map((part) => part.text);
  if (
    parts.length === 0 ||
    typedParts.some(({ text }) => signedLetter.test(text))
  )
    return { actions: [], sure: true };
  const known = actions.map((action) => ({
    action,
    words: {
      label: nameWords(action.label),
      keywords: nameWords(action.keywords ?? ''),
      careful: action.careful === true,
    },
  }));
  const typed = parts.join(' ');
  const best = (
    scoreOf: (words: Words) => number | null,
  ): readonly PaletteAction[] =>
    known
      .flatMap(({ action, words }) => {
        const score = scoreOf(words);
        return score === null ? [] : [{ action, score }];
      })
      .sort((left, right) => right.score - left.score)
      .map(({ action }) => action);

  const sure = best((words) => {
    const sum = sumOf(parts.map((part) => wordScore(part, words)));
    if (sum === null) return null;
    return sum + (words.label.text.startsWith(typed) ? 2 : 0);
  });
  if (sure.length > 0) return { actions: sure, sure: true };
  const initials = /^[a-z]{2,4}$/.test(typed)
    ? best(({ label, careful }) =>
        !careful &&
        label.terms
          .map((term) => term[0])
          .join('')
          .startsWith(typed)
          ? 1
          : null,
      )
    : [];
  if (initials.length > 0) return { actions: initials, sure: false };
  return {
    actions: best((words) =>
      words.careful ? null : sumOf(parts.map((part) => nearScore(part, words))),
    ),
    sure: false,
  };
}
