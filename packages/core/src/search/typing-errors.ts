/**
 * The words that a person can have meant with a typing error.
 *
 * One error is a letter too many, a letter too few, a wrong letter, or two
 * neighbours in the wrong order. A short word allows one error and a long
 * word two. The first letter must be right, or the first two in the wrong
 * order, because a person rarely mistypes the first letter and the rule keeps
 * short words apart. A word with a digit is no typing error: `v12` and `v13`
 * are two things.
 */

/** A shorter word is never read as another word. */
const shortestWord = 4;
const twoErrorsFrom = 8;
const mostWords = 24;

export function typingErrors(
  typed: string,
  words: Iterable<string>,
): readonly { readonly word: string; readonly edits: number }[] {
  if (typed.length < shortestWord || /\p{N}/u.test(typed)) return [];
  const allowed = typed.length >= twoErrorsFrom ? 2 : 1;
  const first = typed.charCodeAt(0);
  const second = typed.charCodeAt(1);
  const found: { word: string; edits: number }[] = [];
  for (const word of words) {
    if (Math.abs(word.length - typed.length) > allowed) continue;
    const start = word.charCodeAt(0);
    if (start !== first && !(start === second && word.charCodeAt(1) === first))
      continue;
    const edits = editsBetween(typed, word, allowed);
    if (edits > 0 && edits <= allowed) found.push({ word, edits });
  }
  return found
    .sort(
      (left, right) =>
        left.edits - right.edits || (left.word < right.word ? -1 : 1),
    )
    .slice(0, mostWords);
}

/** The edits between two words, or `allowed + 1` when there are more. */
export function editsBetween(
  left: string,
  right: string,
  allowed: number,
): number {
  let beforeLast: number[] = [];
  let last = Array.from({ length: right.length + 1 }, (_, at) => at);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    let least = row;
    for (let column = 1; column <= right.length; column += 1) {
      const same = left[row - 1] === right[column - 1];
      let edits = Math.min(
        (last[column] ?? 0) + 1,
        (current[column - 1] ?? 0) + 1,
        (last[column - 1] ?? 0) + (same ? 0 : 1),
      );
      if (
        row > 1 &&
        column > 1 &&
        left[row - 1] === right[column - 2] &&
        left[row - 2] === right[column - 1]
      )
        edits = Math.min(edits, (beforeLast[column - 2] ?? 0) + 1);
      current.push(edits);
      least = Math.min(least, edits);
    }
    if (least > allowed) return allowed + 1;
    beforeLast = last;
    last = current;
  }
  return last[right.length] ?? allowed + 1;
}
