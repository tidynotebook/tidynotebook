/**
 * Puts the change of one person in a text that changed in the meantime. Only
 * the lines that this person changed go into the newest text, so the lines of
 * the other person stay.
 */

/** New lines in the place of `removed` lines of the text before. */
export type LineEdit = {
  readonly at: number;
  readonly removed: readonly string[];
  readonly added: readonly string[];
};

/** The most pairs of lines to compare. A larger change counts as one edit. */
const comparedPairs = 1_000_000;

/** The changes from one list of lines to another one, in their order. */
function editsOf(
  before: readonly string[],
  after: readonly string[],
): readonly LineEdit[] {
  const size = Math.min(before.length, after.length);
  let start = 0;
  while (start < size && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < size - start && before.at(-1 - end) === after.at(-1 - end))
    end += 1;
  const old = before.slice(start, before.length - end);
  const now = after.slice(start, after.length - end);
  const width = now.length + 1;
  const isCompared = old.length * now.length <= comparedPairs;
  const lengths = new Uint32Array(isCompared ? (old.length + 1) * width : 0);
  const same = (row: number, column: number) =>
    lengths[row * width + column] ?? 0;
  if (isCompared)
    for (let row = old.length - 1; row >= 0; row -= 1)
      for (let column = now.length - 1; column >= 0; column -= 1)
        lengths[row * width + column] =
          old[row] === now[column]
            ? same(row + 1, column + 1) + 1
            : Math.max(same(row + 1, column), same(row, column + 1));

  const edits: LineEdit[] = [];
  let [row, column] = [0, 0];
  while (row < old.length || column < now.length) {
    const [oldFrom, nowFrom] = [row, column];
    while (
      (row < old.length || column < now.length) &&
      !(isCompared && row < old.length && old[row] === now[column])
    )
      if (
        column >= now.length ||
        (row < old.length && same(row + 1, column) >= same(row, column + 1))
      )
        row += 1;
      else column += 1;
    const removed = old.slice(oldFrom, row);
    const added = now.slice(nowFrom, column);
    if (removed.length === added.length)
      for (const [index, line] of removed.entries())
        edits.push({
          at: start + oldFrom + index,
          removed: [line],
          added: added.slice(index, index + 1),
        });
    else edits.push({ at: start + oldFrom, removed, added });
    while (row < old.length && old[row] === now[column]) {
      row += 1;
      column += 1;
    }
  }
  return edits;
}

const linesIn = (text: string) => (text ? text.split('\n') : []);

export const lineEdits = (before: string, after: string) =>
  editsOf(linesIn(before), linesIn(after));

const endOf = ({ at, removed }: LineEdit) => at + removed.length;

/** Whether two edits change the same line or add lines at the same place. */
const meets = (one: LineEdit, two: LineEdit) =>
  one.at === two.at && !one.removed.length && !two.removed.length
    ? true
    : one.at < endOf(two) && two.at < endOf(one);

type OwnedEdit = LineEdit & { readonly isMine: boolean };

/** The edits of both persons, with the ones that meet each other together. */
function groupsOf(mine: readonly LineEdit[], theirs: readonly LineEdit[]) {
  const edits: readonly OwnedEdit[] = [
    ...theirs.map((edit) => ({ ...edit, isMine: false })),
    ...mine.map((edit) => ({ ...edit, isMine: true })),
  ].sort(
    // A line that comes before a changed line goes before it.
    (one, two) => one.at - two.at || one.removed.length - two.removed.length,
  );
  const groups: OwnedEdit[][] = [];
  for (const edit of edits) {
    const last = groups.at(-1);
    if (last?.some((other) => meets(other, edit))) last.push(edit);
    else groups.push([edit]);
  }
  return groups;
}

const mark = /^(\s*(?:[-+*]|\d{1,9}[.)])\s+\[)([ xX])(\](?:\s.*)?)$/;

/** The mark of a check box line and all the other text of the line. */
function partsOf(line: string | undefined) {
  const [, start, state, end] = mark.exec(line ?? '') ?? [];
  return state === undefined
    ? null
    : { words: `${start ?? ''}${end ?? ''}`, isDone: state !== ' ' };
}

const marked = (line: string, isDone: boolean) =>
  line.replace(mark, (_line, start: string, _state, end: string) =>
    [start, isDone ? 'x' : ' ', end].join(''),
  );

/**
 * The lines of both persons for one place. `null` when this person only
 * changed a mark or removed a line that now has other words.
 */
function joined(
  before: readonly string[],
  mine: readonly string[],
  theirs: readonly string[],
): readonly string[] | null {
  if (mine.join('\n') === theirs.join('\n')) return theirs;
  if (!mine.join('').trim()) return theirs.join('').trim() ? null : theirs;
  const [old, own, other] = [before, mine, theirs].map((lines) =>
    lines.length === 1 ? partsOf(lines[0]) : null,
  );
  if (old && own?.words === old.words)
    return other?.words === old.words ? mine : null;
  if (old && own && other?.words === old.words && own.isDone === old.isDone)
    return mine.map((line) => marked(line, other.isDone));
  return [...theirs, ...mine];
}

/**
 * The newest text with the change of this person. Where both persons changed
 * the words of one line, both lines stay. The answer is the first line that
 * the change does not fit any more, when there is one.
 */
export function mergeLines(
  before: string,
  mine: string,
  theirs: string,
): { readonly text: string } | { readonly lost: string } {
  const base = linesIn(before);
  const text: string[] = [];
  let next = 0;
  for (const group of groupsOf(
    lineEdits(before, mine),
    lineEdits(before, theirs),
  )) {
    const from = group[0]?.at ?? next;
    const to = Math.max(...group.map(endOf));
    const place = base.slice(from, to);
    const linesOf = (edits: readonly LineEdit[]) => {
      const lines = [...place];
      for (const { at, removed, added } of edits.toReversed())
        lines.splice(at - from, removed.length, ...added);
      return lines;
    };
    const own = group.filter(({ isMine }) => isMine);
    const others = group.filter(({ isMine }) => !isMine);
    const lines =
      own.length && others.length
        ? joined(place, linesOf(own), linesOf(others))
        : linesOf(group);
    if (!lines) return { lost: place[0] ?? '' };
    text.push(...base.slice(next, from), ...lines);
    next = to;
  }
  return { text: [...text, ...base.slice(next)].join('\n') };
}
