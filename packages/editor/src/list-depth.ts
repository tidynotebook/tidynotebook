import type { EditorState } from '@codemirror/state';
import { parseListLine } from './list-line.ts';

/** Whether the depth tools can nest the selected items and move them out. */
export type ListDepthContext = {
  readonly itemIn: boolean;
  readonly itemOut: boolean;
};

/** The depth context of a caret outside every list item. */
export const outsideListDepth: ListDepthContext = {
  itemIn: false,
  itemOut: false,
};

/**
 * Whether a selected line is a list item that the depth commands can move.
 *
 * The formatting row reads this on each move of the caret, so it reads only
 * the selected lines and stops at the first item that can go both ways.
 */
export function listDepthContextOf(state: EditorState): ListDepthContext {
  let itemIn = false;
  for (const range of state.selection.ranges) {
    const last = state.doc.lineAt(range.to).number;
    for (let at = state.doc.lineAt(range.from).number; at <= last; at += 1) {
      const { text } = state.doc.line(at);
      if (parseListLine(text) === null) continue;
      if (indentOf(text) !== '') return { itemIn: true, itemOut: true };
      itemIn = true;
    }
  }
  return { itemIn, itemOut: false };
}

/** The leading white space of one line. */
export function indentOf(lineText: string): string {
  return /^[ \t]*/.exec(lineText)?.[0] ?? '';
}

/**
 * The indentation that nests one list line under the item above it.
 *
 * CommonMark nests an item only when it starts at the content column of the
 * item above it, which is the width of that marker and its gap. For a `1. `
 * item that is three spaces, so the indent unit alone left an ordered item
 * where it was. The walk goes up past blank lines and deeper lines, which
 * belong to the item above, and stops at the first line that is not deeper.
 * That line is the sibling when it is a list line at the same indentation.
 * Returns `null` when no sibling is there, as for the first item of a list,
 * which nothing can nest under.
 */
export function nestedIndent(
  state: EditorState,
  number: number,
): string | null {
  const indent = indentOf(state.doc.line(number).text);
  if (indent.includes('\t')) return null;
  for (let at = number - 1; at >= 1; at -= 1) {
    const text = state.doc.line(at).text;
    if (text.trim() === '') continue;
    const above = indentOf(text);
    if (above.length > indent.length) continue;
    const parsed = parseListLine(text);
    if (parsed === null || above !== indent) return null;
    const column = indent.length + parsed.bullet.length + parsed.gap.length;
    return ' '.repeat(column);
  }
  return null;
}

/**
 * The indentation that moves one list line out to the item that holds it.
 *
 * The parent is the nearest list line above with less indentation. Returns
 * `null` when no parent is there, and the caller then removes one unit.
 */
export function parentIndent(
  state: EditorState,
  number: number,
): string | null {
  const indent = indentOf(state.doc.line(number).text);
  if (indent.includes('\t')) return null;
  for (let at = number - 1; at >= 1; at -= 1) {
    const text = state.doc.line(at).text;
    if (text.trim() === '') continue;
    const above = indentOf(text);
    if (above.length >= indent.length) continue;
    if (parseListLine(text) === null || above.includes('\t')) return null;
    return above;
  }
  return null;
}
