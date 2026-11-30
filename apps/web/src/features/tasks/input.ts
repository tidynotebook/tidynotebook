import type { InputRange, TaskPart, RepeatRule } from '@notesapp/core';
import type { TaskRepeat } from '@notesapp/api-client';

export function keepAfterEdit(
  before: string,
  after: string,
  kept: readonly InputRange[],
) {
  let start = 0,
    end = 0;
  while (
    start < before.length &&
    start < after.length &&
    before[start] === after[start]
  )
    start++;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - end - 1] === after[after.length - end - 1]
  )
    end++;
  const shift = after.length - before.length;
  return kept.flatMap((part) =>
    part.end <= start
      ? [part]
      : part.start >= before.length - end
        ? [{ start: part.start + shift, end: part.end + shift }]
        : [],
  );
}
export function writableRepeat(rule: RepeatRule): TaskRepeat {
  const p = rule.pattern;
  return {
    ...rule,
    pattern: p.frequency === 'weekly' ? { ...p, weekdays: [...p.weekdays] } : p,
  };
}
export function resultText(
  part: TaskPart,
  line: string,
  memberName: (id: string) => string,
) {
  switch (part.kind) {
    case 'repeat':
      return line.slice(part.start, part.end);
    case 'time':
    case 'date':
      return part.value;
    case 'relativeTime':
      return part.value.date + ', ' + part.value.time;
    case 'priority':
      return 'P' + part.value;
    case 'assignee':
      return memberName(part.value);
  }
}
