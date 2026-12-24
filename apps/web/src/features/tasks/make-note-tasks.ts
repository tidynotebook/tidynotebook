/** Makes tasks from lines of a note. It loads with the first one. */
import {
  floatingTimeAt,
  generateUUID,
  loadTaskParser,
  resolveTaskTime,
  type Role,
  type Task,
  type TaskDue,
  type TaskMember,
  type TaskParseContext,
  type TaskPart,
} from '@tidynotebook/core';
import type { CreateTaskInput } from '@tidynotebook/api-client';
import type { LocalStore } from '@tidynotebook/sync';
import { noteAddress } from '../../lib/copy-link.ts';
import { deadlineLabel } from './date-labels.ts';
import { writableRepeat } from './input.ts';
import { sourceNote } from './note-source.ts';
import { localDateOrder } from './parser.ts';
import { tasksWithPending } from './pending.ts';
import { createTaskCommands } from './task-commands.ts';
import { taskPath } from './task-path.ts';

type Parser = Awaited<ReturnType<typeof loadTaskParser>>;

export type NoteLine = {
  readonly text: string;
  /** The heading above the line, as the end of the note address. */
  readonly fragment: string;
};

export type NoteTaskInput = {
  readonly store: LocalStore;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
  readonly role: Role;
  readonly timeZone: string;
  readonly members: readonly TaskMember[];
  readonly zoneOf: (task: Task) => string;
};

export type MadeNoteTasks = {
  readonly message: string;
  /** The path of the new task, or of the one that the line has. */
  readonly path: string | null;
  readonly undo: (() => Promise<void>) | null;
};

const titleLimit = 500;
const descriptionLimit = 10_000;
/** A message names this much of a task. */
const namedLength = 80;

/** The start of a text. It never ends with half of a character. */
function start(text: string, limit: number): string {
  const half = /[\uD800-\uDBFF]/.test(text.charAt(limit - 1));
  return text.slice(0, half ? limit - 1 : limit);
}

/** Whether words stand after a part, so that its removal changes them. */
function wordsFollowPart(text: string, parts: readonly TaskPart[]): boolean {
  return parts.some(({ end }, index) =>
    /[\p{L}\p{N}]/u.test(text.slice(end, parts[index + 1]?.start)),
  );
}

type LineFields = Pick<
  CreateTaskInput,
  | 'title'
  | 'description'
  | 'due'
  | 'repeat'
  | 'priority'
  | 'assigneeId'
  | 'occurrenceId'
>;

/** What the parts of a line say about its task. */
function partFields(
  parts: readonly TaskPart[],
  context: TaskParseContext,
  accountId: string,
) {
  let date: string | undefined;
  let time: string | undefined;
  let repeat: LineFields['repeat'] = null;
  let priority: LineFields['priority'] = 4;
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
    (time === undefined
      ? undefined
      : floatingTimeAt(context.instant, zone).date);
  const due: TaskDue | null =
    date === undefined
      ? null
      : { date, ...(time === undefined ? {} : { time }) };
  return { due, repeat, priority, assigneeId, zone };
}

function isPast(due: TaskDue | null, instant: number, zone: string): boolean {
  if (!due) return false;
  const at = due.time ? resolveTaskTime(due.date, due.time, zone) : null;
  return at === null
    ? due.date < floatingTimeAt(instant, zone).date
    : at < instant;
}

/** The fields of the task of one line. Its dates become the deadline. */
export function noteTaskFields(
  text: string,
  parser: Parser,
  context: TaskParseContext,
  accountId: string,
): LineFields {
  // The database refuses half of a character and the null character.
  const words = text
    .toWellFormed()
    .replaceAll('\0', ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let parsed = parser.parseTaskInput(words, context);
  let read = partFields(parsed.parts, context, accountId);
  // A note tells about past days. They stay words and are no deadline. A
  // repeating task keeps its rule, also when its time of today has passed.
  const past: TaskPart[] = [];
  while (!read.repeat && isPast(read.due, context.instant, read.zone)) {
    past.push(
      ...parsed.parts.filter(
        ({ kind }) => kind !== 'priority' && kind !== 'assignee',
      ),
    );
    parsed = parser.parseTaskInput(words, { ...context, literal: past });
    read = partFields(parsed.parts, context, accountId);
  }
  // A line of dates alone, such as "Friday", is the name of the task.
  const named = parsed.title.trim() !== '';
  if (!named) read = partFields([], context, accountId);
  const title = named ? parsed.title.trim() : words;
  const long = title.length > titleLimit;
  const { due, repeat, priority, assigneeId } = read;
  return {
    title: long ? start(title, titleLimit - 1).trimEnd() + '…' : title,
    // The description keeps the words that the name lost.
    description:
      long || (named && wordsFollowPart(words, parsed.parts))
        ? start(words, descriptionLimit)
        : '',
    due,
    repeat,
    priority,
    assigneeId,
    occurrenceId: generateUUID(),
  };
}

/**
 * What makes two tasks of a note the same: the name, the deadline and the
 * repeat rule. The deadline of a repeating task moves on, so its rule gives
 * the first day.
 */
export function noteTaskKey({
  title,
  due,
  repeat,
}: {
  readonly title: string;
  readonly due?: Task['due'] | undefined;
  readonly repeat?: Task['repeat'] | undefined;
}): string {
  const pattern = Object.entries(repeat?.pattern ?? {}).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return JSON.stringify([
    title,
    repeat?.anchor ?? due?.date,
    due?.time,
    repeat && [repeat.interval, repeat.until, pattern],
  ]);
}

/** What a person reads after the lines became tasks. */
export function madeMessage(
  made: readonly { readonly title: string; readonly deadline: string }[],
  existing: number,
): string {
  const [first] = made;
  if (!first)
    return existing === 1
      ? 'This line is a task already.'
      : 'These lines are tasks already.';
  const { title } = first;
  const name =
    title.length > namedLength
      ? start(title, namedLength).trimEnd() + '…'
      : title;
  const added =
    made.length > 1
      ? `Added ${String(made.length)} tasks.`
      : `Added "${name}".${first.deadline && ` Deadline: ${first.deadline}.`}`;
  if (existing === 0) return added;
  return existing === 1
    ? `${added} 1 line is a task already.`
    : `${added} ${String(existing)} lines are tasks already.`;
}

async function currentTasks(input: NoteTaskInput): Promise<readonly Task[]> {
  const { store, accountId, workspaceId, role, zoneOf } = input;
  const view = await store.tasks.readView(accountId, workspaceId);
  const { tasks } = await tasksWithPending(
    view.tasks,
    view.completions,
    view.queue,
    accountId,
    workspaceId,
    role,
    zoneOf,
    Date.now(),
  );
  return tasks;
}

export async function makeNoteTasks(
  lines: readonly NoteLine[],
  input: NoteTaskInput,
): Promise<MadeNoteTasks> {
  const { store, accountId, workspaceId, fileId, role, zoneOf } = input;
  const commands = createTaskCommands({
    deviceId: store.deviceId,
    roles: new Map([[workspaceId, role]]),
    zoneOf,
    enqueue: (target, command) =>
      store.tasks.enqueue(accountId, target, command),
  });
  const [parser, tasks] = await Promise.all([
    loadTaskParser(),
    currentTasks(input),
  ]);
  const instant = Date.now();
  const today = floatingTimeAt(instant, input.timeZone).date;
  const pathOf = ({ id, due }: Pick<Task, 'id' | 'due'>) =>
    taskPath(
      workspaceId,
      !due ? 'inbox' : due.date > today ? 'upcoming' : 'today',
      id,
    );
  const known = new Map(
    tasks
      .filter(
        (task) =>
          task.state === 'open' &&
          !task.trashedAt &&
          sourceNote(task)?.fileId === fileId,
      )
      .map((task) => [noteTaskKey(task), pathOf(task)]),
  );
  const context: TaskParseContext = {
    instant,
    timeZone: input.timeZone,
    dateOrder: localDateOrder(instant),
    members: input.members,
  };
  const made: { id: string; title: string; deadline: string }[] = [];
  let path: string | null = null,
    existing = 0;
  const undo = async () => {
    const ids = new Set(made.map(({ id }) => id));
    for (const task of await currentTasks(input))
      if (ids.has(task.id) && !task.trashedAt) await commands.trash(task);
  };
  for (const { text, fragment } of lines) {
    const fields = noteTaskFields(text, parser, context, accountId);
    const key = noteTaskKey(fields);
    const same = known.get(key);
    if (same !== undefined) {
      existing += 1;
      path ??= same;
      continue;
    }
    const id = generateUUID();
    await commands.create(workspaceId, {
      ...commands.ids(),
      ...fields,
      id,
      position: generateUUID(),
      reminders: [],
      source: {
        url:
          noteAddress(window.location.origin, workspaceId, fileId) + fragment,
      },
    });
    const added = pathOf({ id, due: fields.due ?? null });
    known.set(key, added);
    if (made.length === 0) path = added;
    made.push({
      id,
      title: fields.title,
      deadline: fields.due
        ? deadlineLabel(fields.due, instant, input.timeZone)
        : '',
    });
  }
  return {
    message: madeMessage(made, existing),
    path,
    undo: made.length > 0 ? undo : null,
  };
}
