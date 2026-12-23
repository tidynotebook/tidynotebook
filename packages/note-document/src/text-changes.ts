/**
 * The changes that turn one text into another, at a bounded cost.
 *
 * The cost of an exact comparison grows with the square of the difference, so
 * each comparison here has a limit. A pair of texts past the limit is compared
 * by lines, then by characters and by words inside the changed lines. A part
 * that is still past its limit is replaced whole. The changes always produce
 * the exact new text. A limit only decides how many characters keep their
 * identity. The number of changes has a limit too, because each change adds
 * its own items to the document.
 *
 * No limit is a time, so one pair of texts gives the same changes on every
 * device.
 */
import { diffArrays } from 'diff/lib/diff/array.js';
import { diffChars } from 'diff/lib/diff/character.js';
import { splitLines } from './recovery.ts';

/** One replaced range of the original text, in UTF-16 code units. */
export type TextChange = {
  readonly offset: number;
  readonly length: number;
  readonly text: string;
};

/** Most character edits that one comparison explores. */
const maxCharacterEdits = 1_000;

/** Most line or word edits that one comparison explores. */
const maxPieceEdits = 2_000;

/**
 * Most steps that the comparisons inside the changed lines take together. The
 * steps of one comparison are the square of its edits.
 */
const maxLineSteps = 8_000_000;

/**
 * Most tokens that one comparison may read again. A repeated text matches at
 * every offset, so a comparison can read the whole text once for each edit.
 */
const maxReadTokens = 20_000_000;

/** Most changes that one text gives. */
const maxChanges = 2_000;

/** Splits text into words, single spaces and single marks. */
function splitWords(text: string): string[] {
  return text.match(/[\p{L}\p{N}]+|[^\p{L}\p{N}]/gu) ?? [];
}

function editLimit(most: number, tokens: number): number {
  return Math.min(most, Math.floor(maxReadTokens / Math.max(tokens, 1)));
}

/** The replacement without the text that both sides start and end with. */
function trimmed(before: string, after: string, offset: number): TextChange {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start += 1;
  // Both halves of a surrogate pair change together.
  if (start > 0 && /[\uD800-\uDBFF]/.test(before.charAt(start - 1))) start -= 1;
  let end = 0;
  while (
    end < shorter - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end += 1;
  if (end > 0 && /[\uDC00-\uDFFF]/.test(before.charAt(before.length - end)))
    end -= 1;
  return {
    offset: offset + start,
    length: before.length - start - end,
    text: after.slice(start, after.length - end),
  };
}

/** The exact changes of one range, or `null` past the limit. */
function characterChanges(
  before: string,
  change: TextChange,
  limit: number,
): TextChange[] | null {
  const parts = diffChars(before, change.text, { maxEditLength: limit });
  if (parts === undefined) return null;
  const changes: TextChange[] = [];
  let offset = change.offset;
  let length = 0;
  let text = '';
  const close = (): void => {
    if (length > 0 || text !== '') changes.push({ offset, length, text });
    offset += length;
    length = 0;
    text = '';
  };
  for (const part of parts) {
    if (part.removed === true) length += part.value.length;
    else if (part.added === true) text += part.value;
    else {
      close();
      offset += part.value.length;
    }
  }
  close();
  return changes;
}

/** One run of changed pieces: lines or words. */
type PieceRun = {
  /** The offset of the first old piece in the old text. */
  readonly offset: number;
  readonly before: readonly string[];
  readonly after: readonly string[];
};

/** The changed runs of pieces, or `null` past the limit. */
function pieceRuns(
  before: readonly string[],
  after: readonly string[],
  limit: number,
): readonly PieceRun[] | null {
  // A number for each distinct piece, so no comparison reads a piece again.
  const numbers = new Map<string, number>();
  const numbered = (pieces: readonly string[]): number[] =>
    pieces.map((piece) => {
      const number = numbers.get(piece) ?? numbers.size;
      numbers.set(piece, number);
      return number;
    });
  const parts = diffArrays(numbered(before), numbered(after), {
    maxEditLength: editLimit(limit, before.length + after.length),
  });
  if (parts === undefined) return null;
  const runs: PieceRun[] = [];
  let offset = 0;
  let from = 0;
  let to = 0;
  let removed = 0;
  let added = 0;
  const close = (): void => {
    const old = before.slice(from, from + removed);
    if (removed > 0 || added > 0)
      runs.push({ offset, before: old, after: after.slice(to, to + added) });
    for (const piece of old) offset += piece.length;
    from += removed;
    to += added;
    removed = 0;
    added = 0;
  };
  for (const part of parts) {
    if (part.removed === true) removed += part.value.length;
    else if (part.added === true) added += part.value.length;
    else {
      close();
      for (let index = 0; index < part.value.length; index += 1)
        offset += before[from + index]?.length ?? 0;
      from += part.value.length;
      to += part.value.length;
    }
  }
  close();
  return runs;
}

/**
 * Joins neighbours until the number of changes is in its limit. A joined
 * change replaces the equal text between its parts, so the shortest equal
 * texts go first.
 */
function limited(before: string, changes: readonly TextChange[]): TextChange[] {
  const endOf = (change: TextChange): number => change.offset + change.length;
  const gaps = changes.slice(1).map((change, index) => ({
    index: index + 1,
    length: change.offset - endOf(changes[index] ?? change),
  }));
  const joins = new Set(
    gaps
      .toSorted((one, two) => one.length - two.length || one.index - two.index)
      .slice(0, Math.max(changes.length - maxChanges, 0))
      .map(({ index }) => index),
  );
  const groups: TextChange[][] = [];
  for (const [index, change] of changes.entries()) {
    const group = groups.at(-1);
    if (group !== undefined && joins.has(index)) group.push(change);
    else groups.push([change]);
  }
  return groups.map((group) => {
    const offset = group[0]?.offset ?? 0;
    let end = offset;
    let text = '';
    for (const change of group) {
      text += before.slice(end, change.offset) + change.text;
      end = endOf(change);
    }
    return { offset, length: end - offset, text };
  });
}

/**
 * The changes that turn `before` into `after`, in text order and apart from
 * each other.
 */
export function textChanges(before: string, after: string): TextChange[] {
  const whole = trimmed(before, after, 0);
  if (whole.length === 0 && whole.text === '') return [];
  if (whole.length === 0 || whole.text === '') return [whole];
  const replaced = before.slice(whole.offset, whole.offset + whole.length);
  const exact = characterChanges(
    replaced,
    whole,
    editLimit(maxCharacterEdits, whole.length + whole.text.length),
  );
  if (exact !== null) return exact;

  const changes: TextChange[] = [];
  let steps = maxLineSteps;
  /** Runs one comparison and takes its steps from those that remain. */
  const spend = (
    most: number,
    size: number,
    run: (limit: number) => TextChange[] | null,
  ): boolean => {
    // Two ranges that differ in more than half of their parts are two
    // different texts, and the parts they share say nothing.
    const limit = Math.min(
      editLimit(most, size),
      Math.floor(Math.sqrt(steps)),
      Math.ceil(size / 2),
    );
    const found = limit === 0 ? null : run(limit);
    let edits = limit;
    if (found !== null) {
      edits = 0;
      for (const change of found) edits += change.length + change.text.length;
      edits = Math.min(edits, limit);
      changes.push(...found);
    }
    steps -= edits * edits;
    return found !== null;
  };
  const compare = (old: string, next: string, offset: number): void => {
    const change = trimmed(old, next, offset);
    if (change.length === 0 && change.text === '') return;
    if (change.length === 0 || change.text === '') {
      changes.push(change);
      return;
    }
    const from = change.offset - offset;
    const range = old.slice(from, from + change.length);
    if (
      spend(maxCharacterEdits, range.length + change.text.length, (limit) =>
        characterChanges(range, change, limit),
      )
    )
      return;
    const oldWords = splitWords(range);
    const nextWords = splitWords(change.text);
    if (
      spend(maxPieceEdits, oldWords.length + nextWords.length, (limit) => {
        const runs = pieceRuns(oldWords, nextWords, limit);
        if (runs === null) return null;
        return runs.map((run) => ({
          offset: change.offset + run.offset,
          length: run.before.join('').length,
          text: run.after.join(''),
        }));
      })
    )
      return;
    changes.push(change);
  };
  const oldLines = splitLines(replaced);
  const nextLines = splitLines(whole.text);
  const runs = pieceRuns(oldLines, nextLines, maxPieceEdits) ?? [
    { offset: 0, before: oldLines, after: nextLines },
  ];
  for (const run of runs) {
    let offset = whole.offset + run.offset;
    if (run.before.length !== run.after.length) {
      compare(run.before.join(''), run.after.join(''), offset);
      continue;
    }
    for (const [index, old] of run.before.entries()) {
      compare(old, run.after[index] ?? '', offset);
      offset += old.length;
    }
  }
  return changes.length > maxChanges ? limited(before, changes) : changes;
}
