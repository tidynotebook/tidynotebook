import { syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import { contentText } from './heading-text.ts';

/** The quote, list and check box marks at the start of a line. */
const lineMarks =
  /^[\s>]*(?:(?<list>[-+*]|\d{1,9}[.)])\s+(?:\[(?<box>[ xX])\]\s+)?)?/;

type Range = { readonly from: number; readonly to: number };

/**
 * The parts of a line with its words: the cells of a table row, or the line
 * itself. The header of a table names its columns, so it has no words.
 */
function wordRanges(state: EditorState, line: Range): readonly Range[] {
  const cells: Range[] = [];
  let table = false;
  syntaxTree(state).iterate({
    from: line.from,
    to: line.to,
    enter: ({ name, from, to }) => {
      if (name === 'TableHeader') {
        table = true;
        return false;
      }
      if (name === 'TableRow') table = true;
      if (name !== 'TableCell') return true;
      cells.push({ from, to });
      return false;
    },
  });
  return table ? cells : [line];
}

type Line = { from: number; text: string; rank: 0 | 1 | 2 };

/**
 * The text of the lines at the cursor or in the selection, without the marks
 * of Markdown, for one task each. Words that are selected in one line are the
 * name of the task. In more lines, the check boxes are the tasks, or else the
 * list items, so that the headings between them make no task. A check box that
 * is done makes no task.
 */
export function taskLines(
  state: EditorState,
): readonly { readonly from: number; readonly text: string }[] {
  const { from, to } = state.selection.main;
  const first = state.doc.lineAt(from);
  const end = state.doc.lineAt(to);
  // A selection of whole lines ends at the start of the next one.
  const last =
    end.number > first.number && to === end.from ? end.number - 1 : end.number;
  const lines: Line[] = [];
  for (let number = first.number; number <= last; number += 1) {
    const line = state.doc.line(number);
    const marks = lineMarks.exec(line.text);
    const start = line.from + (marks?.[0].length ?? 0);
    const selected = from < to && first.number === end.number;
    const low = selected ? Math.max(start, from) : start;
    const high = selected ? Math.max(start, to) : line.to;
    const text = wordRanges(state, line)
      .filter((range) => range.from < high && range.to > low)
      .map((range) => {
        const words = contentText(
          state,
          Math.max(range.from, low),
          Math.min(range.to, high),
        );
        // Only a table cell writes a bar as an escape.
        return range === line ? words : words.replaceAll('\\|', '|');
      })
      .join(' ');
    if (!/[\p{L}\p{N}]/u.test(text)) continue;
    const { list, box } = marks?.groups ?? {};
    if (box?.toLowerCase() === 'x') continue;
    lines.push({ from: line.from, text, rank: box ? 2 : list ? 1 : 0 });
  }
  const rank = Math.max(...lines.map((line) => line.rank));
  return lines
    .filter((line) => line.rank === rank)
    .map(({ from, text }) => ({ from, text }));
}
