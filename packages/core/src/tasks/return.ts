/**
 * The to-dos that a device gives back to a server that lost their newer state,
 * for example after a restore from a backup.
 */
import type { Task, TaskCompletion, TaskReminder } from './model.ts';
import { validTask } from './valid-task.ts';

/** The most to-dos of one request. */
export const taskReturnLimit = 20;

/** One to-do as the server gave it to the device before the loss. */
export type ReturnedTask = Omit<
  Task,
  'workspaceId' | 'createdBy' | 'createdByGrant' | 'trashedAt' | 'trashToken'
> & {
  /** The completions that the server does not have. */
  readonly completions: readonly Omit<
    TaskCompletion,
    'workspaceId' | 'taskId' | 'completedBy'
  >[];
  /** How many milliseconds ago the device knew that this state was the newest. */
  readonly knownFor: number;
};

/** The to-do of the server, and what it changed since the device read it. */
export type HeldTask = {
  readonly task: Task;
  readonly completions: readonly TaskCompletion[];
  readonly changedSince: (fields: readonly string[]) => boolean;
};

export type ReturnContext = {
  readonly workspaceId: string;
  /** The account that sends the to-do. A new row can name no other one. */
  readonly accountId: string;
  readonly member: (accountId: string) => boolean;
  /** Whether no other to-do has the key of the returned source. */
  readonly keyIsFree: boolean;
  readonly now: Date;
};

export type TaskMerge =
  | { readonly kind: 'refused' }
  | {
      readonly kind: 'merged';
      readonly task: Task;
      /** The fields that the server did not have like this. */
      readonly changed: readonly string[];
      readonly added: readonly TaskCompletion[];
      /** The completion of an occurrence that the person opened again. */
      readonly removed: TaskCompletion | null;
    };

export type TaskReturnResult = {
  readonly taskId: string;
  readonly result: 'returned' | 'unchanged' | 'purged' | 'refused';
  readonly task?: Task;
  /** The sent completions that the server has now. */
  readonly completionIds?: readonly string[];
};

const schedule = ['state', 'occurrenceId', 'due', 'repeat'] as const;
const single = ['title', 'description', 'priority'] as const;

/** The JSON of a value, with the names of each object in one order. */
const stable = (value: unknown): string =>
  JSON.stringify(value, (_name, part: unknown) =>
    typeof part === 'object' && part !== null && !Array.isArray(part)
      ? Object.fromEntries(
          Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : part,
  );

const inOrder = (reminders: readonly TaskReminder[]) =>
  [...reminders].sort((a, b) => (a.id < b.id ? -1 : 1));

/** Keeps the reminders that fit the deadline. A sent reminder stays sent. */
function mergedReminders(
  reminders: readonly TaskReminder[],
  others: readonly TaskReminder[],
  due: Task['due'],
): readonly TaskReminder[] {
  const spent = new Set(
    others.flatMap((other) =>
      other.kind === 'absolute' && other.spent ? [other.id] : [],
    ),
  );
  return inOrder(reminders).flatMap<TaskReminder>((reminder) =>
    reminder.kind === 'absolute'
      ? [spent.has(reminder.id) ? { ...reminder, spent: true } : reminder]
      : due?.time === undefined
        ? []
        : [reminder],
  );
}

/** What the server makes of a to-do that it does not have. */
const newTask = (returned: ReturnedTask, ctx: ReturnContext): Task => ({
  id: returned.id,
  workspaceId: ctx.workspaceId,
  title: returned.title,
  description: returned.description,
  priority: returned.priority,
  position: returned.position,
  revision: returned.revision,
  due: returned.due,
  repeat: returned.repeat,
  occurrenceId: returned.occurrenceId,
  state: 'open',
  assigneeId: null,
  source: null,
  reminders: [],
  createdBy: ctx.accountId,
  createdByGrant: null,
  trashedAt: null,
  trashToken: null,
});

function mergedSource(
  returned: Task['source'],
  held: Task['source'],
  { keyIsFree }: ReturnContext,
): Task['source'] {
  if (returned === null || returned.key === null || keyIsFree) return returned;
  if (held !== null) return held;
  return returned.url === null
    ? null
    : { url: returned.url, key: null, clientId: null };
}

/**
 * Joins the state of the device and the state of the server.
 *
 * A group of fields stays as the server has it only when somebody changed it
 * after the device last read the to-do. The deadline, the repeat, the
 * occurrence and the state are one group. So the next date of a repeating to-do
 * comes from one side and is never counted again.
 */
export function mergeReturnedTask(
  returned: ReturnedTask,
  held: HeldTask | null,
  ctx: ReturnContext,
): TaskMerge {
  const before = held?.task ?? newTask(returned, ctx);
  const isNewest = (fields: readonly string[]): boolean =>
    held === null || !held.changedSince(fields);
  // A completed to-do with no completion is in no list.
  const isWhole =
    returned.state === 'open' ||
    [...returned.completions, ...(held?.completions ?? [])].some(
      ({ occurrenceId }) => occurrenceId === returned.occurrenceId,
    );
  const next = {
    ...before,
    ...Object.fromEntries(
      single.flatMap((field) =>
        isNewest([field]) ? [[field, returned[field]]] : [],
      ),
    ),
    ...(isWhole &&
      isNewest(schedule) && {
        state: returned.state,
        occurrenceId: returned.occurrenceId,
        due: returned.due,
        repeat: returned.repeat,
      }),
    ...(isNewest(['source']) && {
      source: mergedSource(returned.source, before.source, ctx),
    }),
    ...(isNewest(['assigneeId']) &&
      (returned.assigneeId === null || ctx.member(returned.assigneeId)) && {
        assigneeId: returned.assigneeId,
      }),
    ...(isNewest(['trashedAt']) && { trashedAt: null, trashToken: null }),
  };
  const [reminders, others] = isNewest(['reminders'])
    ? [returned.reminders, before.reminders]
    : [before.reminders, returned.reminders];
  const merged: Task = {
    ...next,
    reminders: mergedReminders(reminders, others, next.due),
  };
  if (!validTask(merged, ctx.member)) return { kind: 'refused' };
  const wanted = [
    ...single,
    ...schedule,
    'source',
    'assigneeId',
    'reminders',
    'trashedAt',
    'trashToken',
  ] as const;
  const compared: Task = { ...before, reminders: inOrder(before.reminders) };
  const changed = wanted.filter(
    (field) =>
      held === null || stable(merged[field]) !== stable(compared[field]),
  );
  const open = merged.state === 'open' ? merged.occurrenceId : null;
  const added: TaskCompletion[] = [];
  const known = [...(held?.completions ?? [])];
  for (const completion of returned.completions) {
    const isKnown = known.some(
      ({ id, occurrenceId }) =>
        id === completion.id || occurrenceId === completion.occurrenceId,
    );
    if (isKnown || completion.occurrenceId === open) continue;
    const row: TaskCompletion = {
      id: completion.id,
      workspaceId: ctx.workspaceId,
      taskId: returned.id,
      occurrenceId: completion.occurrenceId,
      due: completion.due,
      completedAt: earlier(completion.completedAt, ctx.now),
      completedBy: ctx.accountId,
    };
    known.push(row);
    added.push(row);
  }
  return {
    kind: 'merged',
    task: {
      ...merged,
      revision:
        held !== null && changed.length > 0
          ? Math.max(before.revision + 1, returned.revision)
          : before.revision,
    },
    changed,
    added,
    removed:
      held?.completions.find(({ occurrenceId }) => occurrenceId === open) ??
      null,
  };
}

const earlier = (time: string, now: Date): string =>
  Date.parse(time) > now.getTime() ? now.toISOString() : time;
