import type { InputRange, TaskPart } from '@tidynotebook/core';
import { keptRanges } from './inline-edit.ts';

/**
 * The line with no typed priority, such as `p1`. A choice in the menu takes
 * its place, so the name never says another priority than the task has.
 * `read` parses a line, and `plain` has the words that stay text.
 */
export function withoutPriority(
  line: string,
  plain: readonly InputRange[],
  read: (
    line: string,
    plain: readonly InputRange[],
  ) => readonly TaskPart[] | undefined,
): string {
  const typed = read(line, plain)?.find(({ kind }) => kind === 'priority');
  if (!typed) return line;
  const before = line.slice(0, typed.start);
  const after = line.slice(typed.end);
  const next = /^\s/.test(after)
    ? before + after.slice(1)
    : before.replace(/\s$/, '') + after;
  // A second code counts once the first one is gone.
  return withoutPriority(next, keptRanges(plain, line, next), read);
}

/** The one range of `before` that a new text replaces, and its new words. */
export function changedRange(before: string, after: string) {
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < most && before[start] === after[start]) start += 1;
  let same = 0;
  while (same < most - start && before.at(-1 - same) === after.at(-1 - same))
    same += 1;
  return {
    start,
    end: before.length - same,
    words: after.slice(start, after.length - same),
  };
}

/**
 * Changes the text of a field the way a person types it, so the undo of the
 * browser brings the old text back. Answers false when the field takes no text.
 */
export function typeText(field: HTMLTextAreaElement, text: string): boolean {
  const opener = document.activeElement;
  const { start, end, words } = changedRange(field.value, text);
  field.focus({ preventScroll: true });
  if (document.activeElement !== field) return false;
  field.setSelectionRange(start, end);
  // No other function adds a step to the undo list of a field.
  const isTyped = words
    ? document.execCommand('insertText', false, words)
    : document.execCommand('delete');
  field.setSelectionRange(text.length, text.length);
  if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
  return isTyped;
}
