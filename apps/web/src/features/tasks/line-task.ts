import {
  floatingTimeAt,
  generateUUID,
  type TaskMember,
  type TaskParseContext,
  type TaskPart,
} from '@tidynotebook/core';
import type { CreateTaskInput, TaskDue } from '@tidynotebook/api-client';
import { newTaskBody, writableRepeat } from './input.ts';
import { loadedTaskParser, localDateOrder } from './parser.ts';

/** What the parts of a line say about its task. */
export function partFields(
  parts: readonly TaskPart[],
  context: Pick<TaskParseContext, 'instant' | 'timeZone' | 'members'>,
  accountId: string,
  /** The day of a task whose line names no day. */
  day?: string,
) {
  let date: string | undefined;
  let time: string | undefined;
  let repeat: NonNullable<CreateTaskInput['repeat']> | null = null;
  let priority: CreateTaskInput['priority'] = 4;
  let assigneeId = accountId;
  for (const part of parts)
    switch (part.kind) {
      case 'date':
        date = part.value;
        break;
      case 'time':
        time = part.value;
        break;
      case 'relativeTime':
        ({ date, time } = part.value);
        break;
      case 'repeat':
        repeat = writableRepeat(part.value);
        break;
      case 'priority':
        priority = part.value;
        break;
      case 'assignee':
        assigneeId = part.value;
    }
  const zone =
    context.members.find((member) => member.accountId === assigneeId)
      ?.timeZone ?? context.timeZone;
  date ??=
    repeat?.anchor ??
    (day ||
      (time === undefined
        ? undefined
        : floatingTimeAt(context.instant, zone).date));
  const due: TaskDue | null =
    date === undefined
      ? null
      : { date, ...(time === undefined ? {} : { time }) };
  return { due, repeat, priority, assigneeId, zone };
}

export type TypedLine = {
  readonly line: string;
  readonly description: string;
  /** The day of the list, or nothing. */
  readonly day: string;
  /** When the person pressed Enter. */
  readonly instant: number;
};

/** The task of a line that ended before the full editor was there. */
export function lineTask(
  { line, description, day, instant }: TypedLine,
  {
    accountId,
    deviceId,
    timeZone,
    members,
  }: {
    accountId: string;
    deviceId: string;
    timeZone: string;
    members: readonly TaskMember[];
  },
): CreateTaskInput {
  const context = { instant, timeZone, members };
  const parsed = loadedTaskParser()?.parseTaskInput(line, {
    ...context,
    dateOrder: localDateOrder(instant),
  });
  // A line of dates alone, such as "Friday", is the name of the task.
  const name = parsed?.title.trim();
  const { due, repeat, priority, assigneeId } = partFields(
    (name && parsed?.parts) || [],
    context,
    accountId,
    day,
  );
  return newTaskBody({
    deviceId,
    occurrenceId: generateUUID(),
    title: name || line.trim(),
    description,
    due,
    repeat,
    priority,
    assigneeId,
  });
}
