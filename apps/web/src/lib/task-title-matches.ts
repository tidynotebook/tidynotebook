import type { TaskPart } from '@tidynotebook/core';

export function taskTitleMatches(line: string, parts: readonly TaskPart[]) {
  const matches: { start: number; end: number; parts: TaskPart[] }[] = [];
  for (const part of parts) {
    const last = matches.at(-1);
    if (
      part.kind === 'time' &&
      last &&
      (last.parts[0]?.kind === 'date' ||
        /^(?:every|each)$/i.test(line.slice(last.start, last.end))) &&
      /^\s+$/.test(line.slice(last.end, part.start))
    ) {
      last.end = part.end;
      last.parts.push(part);
    } else {
      matches.push({ start: part.start, end: part.end, parts: [part] });
    }
  }
  return matches;
}
