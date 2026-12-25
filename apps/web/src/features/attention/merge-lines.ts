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
  /** The lines were too many to compare, so some can be the same as before. */
  readonly isCoarse?: true;
};

/**
 * The text of both persons, or the first line that the change does not fit any
 * more. That line is `null` when the texts are too different to compare.
 */
export type MergedLines =
  { readonly text: string } | { readonly lost: string | null };

/** The most pairs of lines to compare. A larger change counts as one edit. */
const comparedPairs = 1_000_000;
/** More than the lines of one text, so more matches win over exact ones. */
const matchWeight = 1_024;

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

/** How well two lines match. Another check mark leaves the line the same. */
function matchOf(one: string | undefined, two: string | undefined): number {
  if (one === two) return matchWeight + 1;
  const words = partsOf(one)?.words;
  return words !== undefined && words === partsOf(two)?.words ? matchWeight : 0;
}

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
  if (old.length * now.length > comparedPairs)
    return [{ at: start, removed: old, added: now, isCoarse: true }];
  const width = now.length + 1;
  const scores = new Uint32Array((old.length + 1) * width);
  const score = (row: number, column: number) =>
    scores[row * width + column] ?? 0;
  /** The score when these two lines go together, or 0. */
  const paired = (row: number, column: number) => {
    const match =
      row < old.length && column < now.length
        ? matchOf(old[row], now[column])
        : 0;
    return match && match + score(row + 1, column + 1);
  };
  for (let row = old.length - 1; row >= 0; row -= 1)
    for (let column = now.length - 1; column >= 0; column -= 1)
      scores[row * width + column] = Math.max(
        paired(row, column),
        score(row + 1, column),
        score(row, column + 1),
      );
  const isPair = (row: number, column: number) => {
    const both = paired(row, column);
    return both > 0 && both === score(row, column);
  };

  const edits: LineEdit[] = [];
  const add = (at: number, removed: readonly string[], added: typeof removed) =>
    edits.push({ at: start + at, removed, added });
  let [row, column] = [0, 0];
  while (row < old.length || column < now.length) {
    const [oldFrom, nowFrom] = [row, column];
    while ((row < old.length || column < now.length) && !isPair(row, column))
      if (
        column >= now.length ||
        (row < old.length && score(row + 1, column) >= score(row, column + 1))
      )
        row += 1;
      else column += 1;
    const removed = old.slice(oldFrom, row);
    const added = now.slice(nowFrom, column);
    if (removed.length === added.length)
      for (const [index, line] of removed.entries())
        add(oldFrom + index, [line], added.slice(index, index + 1));
    else add(oldFrom, removed, added);
    for (; isPair(row, column); row += 1, column += 1)
      if (old[row] !== now[column])
        add(row, old.slice(row, row + 1), now.slice(column, column + 1));
  }
  return edits;
}

const linesIn = (text: string) => (text ? text.split(/\r?\n/) : []);

export const lineEdits = (before: string, after: string) =>
  editsOf(linesIn(before), linesIn(after));

const endOf = ({ at, removed }: LineEdit) => at + removed.length;

/** Whether two edits change the same line or add lines at the same place. */
const meets = (one: LineEdit, two: LineEdit) =>
  one.at === two.at && !one.removed.length && !two.removed.length
    ? true
    : one.at < endOf(two) && two.at < endOf(one);

const isRemoval = ({ removed, added }: LineEdit) =>
  removed.length > 0 && !added.join('').trim();

/** Whether an edit changes the check mark of a line and no words. */
function isMark({ removed, added }: LineEdit) {
  const old = partsOf(removed[0]);
  return (
    removed.length === 1 &&
    added.length === 1 &&
    old !== null &&
    old.words === partsOf(added[0])?.words
  );
}

const isSame = (one: LineEdit, two: LineEdit) =>
  one.at === two.at &&
  one.removed.length === two.removed.length &&
  one.added.join('\n') === two.added.join('\n');

/** The edits of both persons for one place in the text. */
type Place = { readonly mine: LineEdit[]; readonly theirs: LineEdit[] };

/** The edits of both persons, with the ones that meet each other together. */
function placesOf(
  mine: readonly LineEdit[],
  theirs: readonly LineEdit[],
): readonly Place[] {
  const edits = [
    ...theirs.map((edit) => ({ edit, isMine: false })),
    ...mine.map((edit) => ({ edit, isMine: true })),
  ].sort(
    // A line that comes before a changed line goes before it.
    ({ edit: one }, { edit: two }) =>
      one.at - two.at || one.removed.length - two.removed.length,
  );
  const places: Place[] = [];
  for (const { edit, isMine } of edits) {
    const last = places.at(-1);
    const isMet =
      last && [...last.mine, ...last.theirs].some((one) => meets(one, edit));
    const place = isMet ? last : { mine: [], theirs: [] };
    if (!isMet) places.push(place);
    (isMine ? place.mine : place.theirs).push(edit);
  }
  return places;
}

/** The edits of both persons that stay when they meet each other. */
function settled(
  { mine, theirs }: Place,
  isMineNewer: boolean,
): Place | { readonly lost: string | null } {
  const dropped = new Set<LineEdit>();
  const kept: LineEdit[] = [];
  for (const own of mine) {
    const met = theirs.filter((other) => meets(own, other));
    if (met.some((other) => isSame(own, other))) continue;
    if (met.some((other) => own.isCoarse ?? other.isCoarse))
      return { lost: null };
    const lost = { lost: own.removed[0] ?? '' };
    if (isMark(own) && met.length > 0) return lost;
    if (isRemoval(own) && !met.every(isRemoval)) return lost;
    let { added } = own;
    for (const other of met) {
      if (isMark(other)) {
        // New words take the mark. For more lines, no line is the marked one.
        if (own.removed.length > 1 || added.length > 1) return lost;
        const isDone = partsOf(other.added[0])?.isDone ?? false;
        added = added.map((line) => marked(line, isDone));
        dropped.add(other);
      } else if (
        isMineNewer &&
        own.removed.length === 1 &&
        other.removed.length === 1
      )
        dropped.add(other);
    }
    kept.push({ ...own, added });
  }
  return {
    mine: kept,
    theirs: theirs.map((other) =>
      dropped.has(other) ? { ...other, added: [] } : other,
    ),
  };
}

/** The lines of a place. A line that both persons wrote is there one time. */
function linesAt(
  base: readonly string[],
  { mine, theirs }: Place,
  from: number,
  to: number,
): readonly string[] {
  const written = theirs
    .flatMap(({ added }) => added)
    .filter((line) => line.trim());
  const own = mine.map((edit) => {
    const added = edit.added.filter((line) => {
      const index = written.indexOf(line);
      if (index >= 0) written.splice(index, 1);
      return index < 0;
    });
    return { ...edit, added: added.join('').trim() ? added : [] };
  });
  const isEdited = (at: number) =>
    [...theirs, ...mine].some((edit) => edit.at <= at && at < endOf(edit));
  return Array.from(
    { length: to - from + 1 },
    (_, index) => from + index,
  ).flatMap((at) => [
    ...[...theirs, ...own].flatMap((edit) =>
      edit.at === at ? edit.added : [],
    ),
    ...(at < to && !isEdited(at) ? base.slice(at, at + 1) : []),
  ]);
}

/**
 * Puts the edits of both persons in one text. Where both persons changed the
 * words of one line, both lines stay, or only mine when it is newer.
 */
function join(
  before: string,
  mine: readonly LineEdit[],
  theirs: readonly LineEdit[],
  isMineNewer = false,
): MergedLines {
  const base = linesIn(before);
  const text: string[] = [];
  let next = 0;
  for (const place of placesOf(mine, theirs)) {
    const edits = [...place.mine, ...place.theirs];
    const from = Math.min(...edits.map(({ at }) => at));
    const to = Math.max(...edits.map(endOf));
    const isShared = place.mine.length > 0 && place.theirs.length > 0;
    const stays = isShared ? settled(place, isMineNewer) : place;
    if ('lost' in stays) return stays;
    text.push(
      ...base.slice(next, from),
      ...(isShared
        ? linesAt(base, stays, from, to)
        : applied(base, edits, from, to)),
    );
    next = to;
  }
  return { text: [...text, ...base.slice(next)].join('\n') };
}

/** The lines of a place after the edits of one person. */
function applied(
  base: readonly string[],
  edits: readonly LineEdit[],
  from: number,
  to: number,
): readonly string[] {
  const lines = base.slice(from, to);
  for (const { at, removed, added } of edits.toReversed())
    lines.splice(at - from, removed.length, ...added);
  return lines;
}

/**
 * The edits that take my earlier changes back which the newest text does not
 * hold, for example because I discarded them. `start` is the text before them.
 */
function missingChanges(before: string, start: string, theirs: string) {
  const edits = lineEdits(start, theirs);
  const written = new Set(
    edits.flatMap(({ added }) => added).filter((line) => line.trim()),
  );
  let moved = 0;
  return lineEdits(before, start).filter(({ at, removed, added }) => {
    const old = { at: at + moved, removed: added, added: removed };
    moved += added.length - removed.length;
    return added.length > 0
      ? !edits.some((edit) => meets(old, edit))
      : !removed.some((line) => written.has(line));
  });
}

/**
 * The newest text with the change of this person, from `before` to `mine`.
 * `start` is the text on the server when earlier changes of this person waited
 * too, so the lines that only these changed are not lines of the other person.
 */
export function mergeLines(
  before: string,
  mine: string,
  theirs: string,
  start = before,
): MergedLines {
  const missing = missingChanges(before, start, theirs);
  const own = lineEdits(before, mine);
  if (missing.length === 0) return join(before, own, lineEdits(before, theirs));
  const base = join(before, [], missing);
  const rebased = join(before, own, missing, true);
  if ('lost' in base) return base;
  if ('lost' in rebased) return rebased;
  return join(
    base.text,
    lineEdits(base.text, rebased.text),
    lineEdits(base.text, theirs),
  );
}
