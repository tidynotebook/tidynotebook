/** The to-dos in an export of this app. */
import {
  importedTaskId,
  createTask,
  generateUUID,
  isOccurrenceId,
  type RepeatRule,
  type TaskReminder,
} from '@tidynotebook/core';
import type { CreateTaskInput } from '@tidynotebook/api-client';
import { counted } from '../../lib/import-result.ts';
import { writableRepeat } from '../tasks/input.ts';
import { sourceAddress } from '../tasks/source-link.ts';
import type { SourceFile } from './sources.ts';

/** An export has this file at its top, or in the one folder that it opened to. */
const tasksPath = /^(?:[^/]+\/)?\.tidynotebook\/tasks\.json$/;
const maxTasksBytes = 32 * 1024 * 1024;
const maxAddress = 2048;

type ExportedTask = Omit<CreateTaskInput, 'mutationId' | 'deviceId'> & {
  readonly workspaceId: string;
};

export type ExportedTasks = {
  readonly open: readonly ExportedTask[];
  readonly finished: number;
  readonly trashed: number;
  /** The to-dos that this app cannot read. */
  readonly unread: number;
};

type Json = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

const oneOf = <T>(choices: readonly T[], value: unknown): T | undefined =>
  choices.find((choice) => choice === value);

const weekdays = [1, 2, 3, 4, 5, 6, 7] as const;

function patternOf(value: unknown): RepeatRule['pattern'] | undefined {
  if (!isObject(value)) return undefined;
  const { frequency, on, month, day } = value;
  if (frequency === 'daily' || frequency === 'weekdays') return { frequency };
  if (frequency === 'weekly' && Array.isArray(value['weekdays'])) {
    const days = value['weekdays'].map((item) => oneOf(weekdays, item));
    const known = days.filter((item) => item !== undefined);
    return known.length === days.length
      ? { frequency, weekdays: known }
      : undefined;
  }
  if (
    frequency === 'yearly' &&
    typeof month === 'number' &&
    typeof day === 'number'
  )
    return { frequency, month, day };
  if (frequency !== 'monthly' || !isObject(on)) return undefined;
  const date = on['day'] === 'last' ? 'last' : Number(on['day'] ?? NaN);
  if (date === 'last' || Number.isInteger(date))
    return { frequency, on: { day: date } };
  const ordinal = oneOf([1, 2, 3, 4, 'last'] as const, on['ordinal']);
  const weekday = oneOf(weekdays, on['weekday']);
  return ordinal === undefined || weekday === undefined
    ? undefined
    : { frequency, on: { ordinal, weekday } };
}

function repeatOf(value: unknown): RepeatRule | undefined {
  if (!isObject(value)) return undefined;
  const pattern = patternOf(value['pattern']);
  const anchor = textOf(value['anchor']);
  const until = textOf(value['until']);
  const { interval } = value;
  return pattern === undefined ||
    anchor === undefined ||
    typeof interval !== 'number'
    ? undefined
    : { pattern, anchor, interval, ...(until === undefined ? {} : { until }) };
}

function dueOf(value: unknown): CreateTaskInput['due'] | undefined {
  if (!isObject(value)) return undefined;
  const date = textOf(value['date']);
  const time = textOf(value['time']);
  return date === undefined
    ? undefined
    : { date, ...(time === undefined ? {} : { time }) };
}

/** A reminder with a new identity, or `undefined` for one with no use now. */
function reminderOf(
  value: unknown,
  before: string | undefined,
  occurrenceId: string,
): TaskReminder | undefined {
  if (!isObject(value)) return undefined;
  const id = generateUUID();
  const { kind, minutes, spent } = value;
  if (kind === 'automatic') return { id, kind };
  if (kind === 'relative' && typeof minutes === 'number')
    return { id, kind, minutes };
  const date = textOf(value['date']);
  const time = textOf(value['time']);
  if (kind !== 'absolute' || date === undefined || time === undefined)
    return undefined;
  const isCurrent = spent !== true && value['occurrenceId'] === before;
  return isCurrent
    ? { id, kind, date, time, occurrenceId, spent: false }
    : undefined;
}

/** A value that is not there is `null`, and one that is wrong is not. */
const orNull = <T>(value: unknown, read: (value: unknown) => T | undefined) =>
  value === undefined || value === null ? null : read(value);

function taskOf(value: Json): ExportedTask | null {
  const id = textOf(value['id'])?.toLowerCase();
  const workspaceId = textOf(value['workspaceId'])?.toLowerCase();
  const due = orNull(value['due'], dueOf);
  const repeat = orNull(value['repeat'], repeatOf);
  const { source, reminders } = value;
  if (
    id === undefined ||
    !isOccurrenceId(id) ||
    workspaceId === undefined ||
    !isOccurrenceId(workspaceId) ||
    due === undefined ||
    repeat === undefined
  )
    return null;
  const occurrenceId = generateUUID();
  const before = textOf(value['occurrenceId']);
  const url = sourceAddress(textOf(isObject(source) ? source['url'] : null));
  const task: ExportedTask = {
    id,
    workspaceId,
    occurrenceId,
    position: textOf(value['position'])?.slice(0, 256) || id,
    title: textOf(value['title']) ?? '',
    description: textOf(value['description']) ?? '',
    due,
    priority: oneOf([1, 2, 3, 4] as const, value['priority']) ?? 4,
    assigneeId: textOf(value['assigneeId']) ?? null,
    repeat: repeat && writableRepeat(repeat),
    reminders: (Array.isArray(reminders) ? reminders : []).flatMap(
      (reminder) => reminderOf(reminder, before, occurrenceId) ?? [],
    ),
    ...(url === null || url.href.length > maxAddress
      ? {}
      : { source: { url: url.href } }),
  };
  const result = createTask(task, {
    accountId: '',
    workspaceId,
    role: 'owner',
    member: () => true,
    automaticId: null,
    grantId: null,
    clientId: null,
  });
  return result.kind === 'created' ? task : null;
}

/** The to-dos of the text of an export, or `null` for another text. */
export function readExportedTasks(text: string): ExportedTasks | null {
  let content: unknown;
  try {
    content = JSON.parse(text);
  } catch {
    return null;
  }
  const tasks: unknown = isObject(content) ? content['tasks'] : null;
  if (!Array.isArray(tasks)) return null;
  const open = new Map<string, { task: ExportedTask; made: number }>();
  let finished = 0;
  let trashed = 0;
  let unread = 0;
  for (const value of tasks) {
    if (!isObject(value)) unread += 1;
    else if (typeof value['trashedAt'] === 'string') trashed += 1;
    else if (value['state'] === 'completed') finished += 1;
    else {
      const task = value['state'] === 'open' ? taskOf(value) : null;
      if (task === null) unread += 1;
      else
        open.set(task.id, {
          task,
          made: Date.parse(textOf(value['createdAt']) ?? '') || 0,
        });
    }
  }
  // The file has no order. The server gives each to-do the time of its arrival,
  // so this order keeps the sort by the date added correct.
  const inOrder = [...open.values()].sort((a, b) => a.made - b.made);
  return {
    open: inOrder.map(({ task }) => task),
    finished,
    trashed,
    unread,
  };
}

/** Takes the to-dos out of the files. A file that does not open stays there. */
export async function withExportedTasks(files: readonly SourceFile[]): Promise<{
  readonly files: readonly SourceFile[];
  readonly tasks: ExportedTasks | undefined;
}> {
  const kept: SourceFile[] = [];
  const found: ExportedTasks[] = [];
  for (const file of files) {
    if (!tasksPath.test(file.path)) {
      kept.push(file);
      continue;
    }
    const tasks =
      file.size > maxTasksBytes
        ? null
        : await file.read().then(
            (bytes) => readExportedTasks(new TextDecoder().decode(bytes)),
            () => null,
          );
    if (tasks === null) kept.push({ ...file, refused: 'tasks' });
    else found.push(tasks);
  }
  if (found.length === 0) return { files: kept, tasks: undefined };
  const sum = (count: (tasks: ExportedTasks) => number) =>
    found.reduce((total, tasks) => total + count(tasks), 0);
  return {
    files: kept,
    tasks: {
      open: [
        ...new Map(
          found.flatMap(({ open }) => open.map((task) => [task.id, task])),
        ).values(),
      ],
      finished: sum(({ finished }) => finished),
      trashed: sum(({ trashed }) => trashed),
      unread: sum(({ unread }) => unread),
    },
  };
}

/** The identity that a to-do gets, which is the same for each import. */
export const newTaskId = (
  { id, workspaceId: from }: ExportedTask,
  workspaceId: string,
): string =>
  from === workspaceId.toLowerCase() ? id : importedTaskId(workspaceId, id);

export const taskCount = (count: number) => counted(count, 'task', 'tasks');

/** What the preview says about the to-dos that stay out. */
export function tasksLeftLine(
  { finished, trashed, unread }: ExportedTasks,
  existing: number,
): string {
  const parts = [
    ...(existing === 0
      ? []
      : [`${taskCount(existing)} in the workspace already or in its Trash`]),
    ...(finished === 0 ? [] : [`${String(finished)} finished`]),
    ...(trashed === 0 ? [] : [`${String(trashed)} from Trash`]),
    ...(unread === 0 ? [] : [`${String(unread)} that the app cannot read`]),
  ];
  return parts.length === 0
    ? ''
    : `Tasks that stay out: ${new Intl.ListFormat('en-GB').format(parts)}.`;
}
