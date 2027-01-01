import type { TaskPart } from '@tidynotebook/core';
import type { taskTitleMatches } from '../../lib/task-title-matches.ts';
import { repeatLabel } from './repeat-label.ts';
import { dayLabel } from './date-labels.ts';

function matchValue(part: TaskPart, memberName: (id: string) => string) {
  switch (part.kind) {
    case 'repeat': {
      const { until } = part.value;
      const end = until ? ' until ' + dayLabel(until) : '';
      return 'Repeat, ' + repeatLabel(part.value, true) + end;
    }
    case 'date':
      return 'Deadline, ' + dayLabel(part.value);
    case 'time':
      return 'Time, ' + part.value;
    case 'relativeTime':
      return 'Deadline, ' + dayLabel(part.value.date) + ', ' + part.value.time;
    case 'priority':
      return 'Priority, P' + part.value;
    case 'assignee':
      return 'Assignee, ' + memberName(part.value);
  }
}

/** What a screen reader says about each match. Two matches can say the same. */
export function matchWords(
  matches: ReturnType<typeof taskTitleMatches>,
  memberName: (id: string) => string,
) {
  const said = new Set<string>();
  return matches.flatMap(({ parts }) => {
    const words = parts
      .map((part) => matchValue(part, memberName))
      .filter((value) => !said.has(value) && said.add(value));
    const kind = parts[0]?.kind;
    return kind && words.length ? [{ kind, words: words.join(', ') }] : [];
  });
}
