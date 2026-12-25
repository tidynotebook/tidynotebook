/**
 * Text that a person typed for new tasks before the field was there. A line
 * break is a press on Enter, so the text can hold more than one task.
 */

/** The first task of the text, and the text after its Enter if there was one. */
export function firstTyped(typed: string): {
  readonly line: string;
  readonly rest: string | null;
} {
  const text = typed.replace(/^\s*\n/, '');
  const end = text.indexOf('\n');
  return end < 0
    ? { line: text, rest: null }
    : { line: text.slice(0, end), rest: text.slice(end + 1) };
}

/** The text that a person added to `saved` during its save. */
export function typedAfter(saved: string, now: string): string {
  let same = 0;
  while (same < saved.length && saved[same] === now[same]) same += 1;
  return now.slice(same);
}

/** All the text as one name, when the first task could not be added. */
export function joinTyped(line: string, rest: string): string {
  return [line, ...rest.split('\n')]
    .map((text) => text.trim())
    .filter(Boolean)
    .join(' ');
}
