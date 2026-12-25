/**
 * Which step of a newer description is a step of an older one. The screen, a
 * check mark and typed words all use this one answer, so a change goes to the
 * step that the person sees.
 */
import { stepLine } from './task-step-count.ts';

type Line = {
  /** The same for two lines that say the same, checked or not. */
  readonly words: string;
  /** The number of the step, or -1 for another line. */
  readonly step: number;
};

/** The most pairs of lines to compare. Larger changes match by words only. */
const comparedPairs = 1_000_000;

function linesOf(description: string): readonly Line[] {
  let steps = 0;
  return description.split('\n').flatMap((content) => {
    const match = stepLine.exec(content);
    if (match) return [{ words: `- ${match[3]?.trim() ?? ''}`, step: steps++ }];
    const words = content.trim();
    return words ? [{ words: `  ${words}`, step: -1 }] : [];
  });
}

/** The longest list of lines that both have in the same order, as pairs. */
function sameLines(before: readonly Line[], after: readonly Line[]) {
  const same = (one: number, two: number) =>
    before[one]?.words === after[two]?.words;
  const size = Math.min(before.length, after.length);
  const pairs: [number, number][] = [];
  let start = 0;
  while (start < size && same(start, start)) pairs.push([start, start++]);
  let end = 0;
  while (
    end < size - start &&
    same(before.length - 1 - end, after.length - 1 - end)
  )
    end += 1;
  const rows = before.length - end - start;
  const columns = after.length - end - start;
  if (rows * columns <= comparedPairs) {
    const width = columns + 1;
    const lengths = new Uint16Array((rows + 1) * width);
    const lengthAt = (row: number, column: number) =>
      lengths[row * width + column] ?? 0;
    for (let row = rows - 1; row >= 0; row -= 1)
      for (let column = columns - 1; column >= 0; column -= 1)
        lengths[row * width + column] = same(start + row, start + column)
          ? lengthAt(row + 1, column + 1) + 1
          : Math.max(lengthAt(row + 1, column), lengthAt(row, column + 1));
    let row = 0;
    let column = 0;
    while (row < rows && column < columns) {
      if (same(start + row, start + column))
        pairs.push([start + row++, start + column++]);
      else if (lengthAt(row + 1, column) >= lengthAt(row, column + 1)) row += 1;
      else column += 1;
    }
  }
  for (let left = end; left > 0; left -= 1)
    pairs.push([before.length - left, after.length - left]);
  return pairs;
}

/**
 * The number in `after` of each step of `before` that is still there. First
 * the lines that did not move, then a step that moved with its words. What is
 * left between the same two lines is a step with new words, when no step was
 * added or removed there.
 */
export function matchSteps(
  before: string,
  after: string,
): ReadonlyMap<number, number> {
  const old = linesOf(before);
  const now = linesOf(after);
  const steps = new Map<number, number>();
  const taken = new Set<number>();
  function pair(one: Line | undefined, two: Line | undefined) {
    if (!one || !two || one.step < 0 || two.step < 0) return;
    steps.set(one.step, two.step);
    taken.add(two.step);
  }
  const anchors = sameLines(old, now);
  for (const [one, two] of anchors) pair(old[one], now[two]);
  const lost = (line: Line) => line.step >= 0 && !steps.has(line.step);
  const added = (line: Line) => line.step >= 0 && !taken.has(line.step);
  const moved = Map.groupBy(now.filter(added), ({ words }) => words);
  for (const line of old.filter(lost))
    pair(line, moved.get(line.words)?.shift());
  let [one, two] = [0, 0];
  for (const [nextOne, nextTwo] of [...anchors, [old.length, now.length]]) {
    const changed = old.slice(one, nextOne).filter(lost);
    const places = now.slice(two, nextTwo).filter(added);
    if (changed.length === places.length)
      for (const [index, line] of changed.entries()) pair(line, places[index]);
    [one = 0, two = 0] = [nextOne, nextTwo];
  }
  return steps;
}
