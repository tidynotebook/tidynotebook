/**
 * Whether a line stands in a fenced code block or a display math block, read
 * from the lines above it and not from the syntax tree.
 */
import type { EditorState } from '@codemirror/state';
import {
  closingDisplayMathFence,
  openingDisplayMathFence,
} from '@tidynotebook/markdown';

/** Matches a code fence opener or closer with its indentation. */
const fenceLinePattern = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/** A fenced block that is open at the start of a line. */
type OpenFence =
  | { readonly kind: 'code'; readonly marker: string }
  | { readonly kind: 'math'; readonly length: number };

/** The fenced block that one line opens, or null. */
function fenceOpenedBy(text: string): OpenFence | null {
  const match = fenceLinePattern.exec(text);
  if (match !== null) {
    const marker = match[1] ?? '';
    // A backtick fence takes no backtick in its info string, so `` ```a` ``
    // is text and opens nothing.
    if (!(marker.startsWith('`') && (match[2] ?? '').includes('`')))
      return { kind: 'code', marker };
  }
  const math = openingDisplayMathFence(text);
  if (math !== null)
    return { kind: 'math', length: math.markTo - math.markFrom };
  return null;
}

/** Whether one line closes the fenced block that is open above it. */
function closesFence(open: OpenFence, text: string): boolean {
  if (open.kind === 'math')
    return closingDisplayMathFence(text, open.length) >= 0;
  const match = fenceLinePattern.exec(text);
  if (match === null) return false;
  const marker = match[1] ?? '';
  return (
    marker[0] === open.marker[0] &&
    marker.length >= open.marker.length &&
    (match[2] ?? '').trim() === ''
  );
}

/**
 * The fenced code block or the display math block that is open at the start
 * of the given line, or null.
 *
 * The scan starts at the first line, because a fence is only defined by the
 * lines above it. Twenty thousand lines cost one pass of small string tests,
 * which is well inside one key press. A code fence inside display math is
 * formula text and a `$$` line inside code is code, so one walk reads both.
 */
function openFenceAt(state: EditorState, lineNumber: number): OpenFence | null {
  let open: OpenFence | null = null;
  for (let number = 1; number < lineNumber; number += 1) {
    const text = state.doc.line(number).text;
    if (open === null) open = fenceOpenedBy(text);
    else if (closesFence(open, text)) open = null;
  }
  return open;
}

/** Reports whether the given line sits inside an open fenced code block. */
export function insideCodeFence(
  state: EditorState,
  lineNumber: number,
): boolean {
  return openFenceAt(state, lineNumber)?.kind === 'code';
}

/**
 * Reports whether the given line sits inside a fenced code block or a
 * display math block, where a list marker or a quote mark is content.
 */
export function insideFencedBlock(
  state: EditorState,
  lineNumber: number,
): boolean {
  return openFenceAt(state, lineNumber) !== null;
}
