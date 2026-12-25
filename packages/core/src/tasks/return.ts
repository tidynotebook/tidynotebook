/**
 * The to-dos that a device gives back to a server that lost their newer state,
 * for example after a restore from a backup.
 *
 * Several devices can give the same to-do back, and people can work on before
 * that. So each group of fields takes the newest state that somebody knew, and
 * the result does not depend on the order of the devices. A change on the
 * server after a device last read the to-do is newer than what the device
 * knows. Between two returned states, the higher revision is the newer one.
 */
import { syncRetentionDays } from '../files/snapshot.ts';
import { canonicalJson } from '../files/digest.ts';
import type { Task, TaskCompletion, TaskReminder } from './model.ts';
import { uncheckSteps } from './steps.ts';
import { validTask } from './valid-task.ts';

/** The most to-dos of one request. */
export const taskReturnLimit = 20;

/** The most completions of one to-do in a request. */
export const returnedCompletionLimit = 100;

/** The highest revision that a return can bring. */
const returnedRevisionLimit = 1_000_000_000;

/** How long the server knows that a to-do was deleted for good. */
const deletionKnownFor = syncRetentionDays * 24 * 60 * 60 * 1000;

/** One to-do as the server gave it to the device before the loss. */
export type ReturnedTask = Omit<
  Task,
  'workspaceId' | 'createdBy' | 'createdByGrant' | 'trashedAt' | 'trashToken'
> & {
  /**
   * The completions that the device had, also the ones that the server has. A
   * device with more than the limit sends the ones that the server lacks first.
   */
  readonly completions: readonly Omit<
    TaskCompletion,
    'workspaceId' | 'taskId' | 'completedBy'
  >[];
  /** The completions that the server has, and that were taken back. */
  readonly reopened: readonly string[];
  /** How many milliseconds ago the device knew that this state was the newest. */
  readonly knownFor: number;
};

/** The last change of a field on the server. */
export type FieldChange = {
  /** Whether it came after the device last read the to-do. */
  readonly isLater: boolean;
  /** The revision that the device knew, when a return made the change. */
  readonly knownRevision: number | null;
};

/** The to-do of the server, and what the server knows about its fields. */
export type HeldTask = {
  readonly task: Task;
  readonly completions: readonly TaskCompletion[];
  readonly changes: Readonly<Partial<Record<string, FieldChange>>>;
  /** Whether a revision that the device knew came after its last read. */
  readonly isForked: boolean;
  /** The highest revision that a device with a return knew, or 0. */
  readonly knownRevision: number;
  /** The completions that came with a return. */
  readonly returnedCompletions: ReadonlySet<string>;
};

export type ReturnContext = {
  readonly workspaceId: string;
  /** The account that sends the to-do. A new row can name no other one. */
  readonly accountId: string;
  readonly member: (accountId: string) => boolean;
  /** Whether the sender uses this app. */
  readonly ownApp: (clientId: string) => boolean;
  /** Whether no other to-do has the key of the returned source. */
  readonly keyIsFree: boolean;
  readonly now: Date;
};

export type TaskMerge =
  | { readonly kind: 'refused' | 'expired' }
  | {
      readonly kind: 'merged';
      readonly task: Task;
      /** The fields that have the state of the device now. */
      readonly changed: readonly string[];
      /** The texts of the device that a later text of the server replaced. */
      readonly conflicts: readonly TextField[];
      /** Whether the server has to record the return. */
      readonly isRecorded: boolean;
      readonly added: readonly TaskCompletion[];
      /** The completions that the person took back before the loss. */
      readonly removed: readonly TaskCompletion[];
      /** The completions of the server that get the checks of their steps. */
      readonly filled: readonly TaskCompletion[];
      /** The date and the text, when an edit of the person changed the value. */
      readonly edited: readonly ('due' | 'description')[];
    };

export type TaskReturnResult = {
  readonly taskId: string;
  readonly result: 'returned' | 'unchanged' | 'purged' | 'expired' | 'refused';
  readonly task?: Task;
  /** The sent texts that the to-do did not get, because a person wrote later. */
  readonly conflicts?: readonly TextField[];
  /** The sent completions that the server has now. */
  readonly completionIds?: readonly string[];
};

const schedule = ['state', 'occurrenceId', 'due', 'repeat'] as const;
const texts = ['title', 'description'] as const;
type TextField = (typeof texts)[number];
const single = ['title', 'description', 'priority'] as const;
const comparedParts = [...single, ...schedule, 'assigneeId', 'source'] as const;

const inOrder = (reminders: readonly TaskReminder[]) =>
  [...reminders].sort((a, b) => (a.id < b.id ? -1 : 1));

const isSame = (a: unknown, b: unknown): boolean =>
  canonicalJson(a) === canonicalJson(b);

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

/**
 * The source that the to-do can get from this sender, or `undefined` when the
 * source stays as the server has it. Only the own app of a person sets one.
 */
function takenSource(
  { source }: ReturnedTask,
  held: Task['source'],
  { keyIsFree, ownApp }: ReturnContext,
): Task['source'] | undefined {
  if (source === null || isSame(source, held)) return source;
  const { clientId, key } = source;
  const isHeld =
    held !== null && held.clientId === clientId && held.key === key;
  if (clientId === null ? key !== null : !isHeld && !ownApp(clientId))
    return undefined;
  if (key === null || keyIsFree) return source;
  if (held !== null) return undefined;
  return source.url === null
    ? null
    : { url: source.url, key: null, clientId: null };
}

/**
 * Whether the server lost a state that the device knew. It lost nothing when
 * each revision that the device knew came before the last read of the device.
 */
const isLost = (returned: ReturnedTask, held: HeldTask): boolean =>
  returned.revision > held.task.revision || held.isForked;

/** Which groups of fields are newer on the device than on the server. */
function newerGroups(
  returned: ReturnedTask,
  held: HeldTask | null,
): (fields: readonly string[]) => boolean {
  if (held === null) return () => true;
  if (!isLost(returned, held)) return () => false;
  return (fields) =>
    fields.every((field) => {
      const last = held.changes[field];
      if (last === undefined) return true;
      return last.knownRevision === null
        ? !last.isLater
        : returned.revision > last.knownRevision;
    });
}

/**
 * The texts that only the device has, because a person changed the text on the
 * server after the device last read it. The checks of steps are not words.
 */
function conflictingTexts(
  returned: ReturnedTask,
  held: HeldTask | null,
): readonly TextField[] {
  if (held === null || !isLost(returned, held)) return [];
  return texts.filter((field) => {
    const last = held.changes[field];
    return (
      last?.isLater === true &&
      last.knownRevision === null &&
      uncheckSteps(returned[field]).description !==
        uncheckSteps(held.task[field]).description
    );
  });
}

type Join = {
  readonly isNewer: (fields: readonly string[]) => boolean;
  /** Whether the date, the repeat, the occurrence and the state are taken. */
  readonly hasSchedule: boolean;
  /** The new source, or `undefined` when it stays. */
  readonly source: Task['source'] | undefined;
};

/** Which parts of the device the to-do of the server takes. */
function joinOf(
  returned: ReturnedTask,
  held: HeldTask | null,
  before: Task,
  ctx: ReturnContext,
): Join {
  const isNewer = newerGroups(returned, held);
  // A completed to-do with no completion is in no list.
  const isWhole =
    returned.state === 'open' ||
    [...returned.completions, ...(held?.completions ?? [])].some(
      ({ occurrenceId }) => occurrenceId === returned.occurrenceId,
    );
  const takesSource =
    isNewer(['source']) || (held !== null && !held.changes.source);
  return {
    isNewer,
    hasSchedule: isWhole && isNewer(schedule),
    source: takesSource ? takenSource(returned, before.source, ctx) : undefined,
  };
}

/** The to-do with each part that is newer on the device, without reminders. */
function joinedTask(
  returned: ReturnedTask,
  before: Task,
  { isNewer, hasSchedule, source }: Join,
  { member }: ReturnContext,
): Task {
  const { assigneeId } = returned;
  return {
    ...before,
    ...Object.fromEntries(
      single.flatMap((field) =>
        isNewer([field]) ? [[field, returned[field]]] : [],
      ),
    ),
    ...(hasSchedule && {
      state: returned.state,
      occurrenceId: returned.occurrenceId,
      due: returned.due,
      repeat: returned.repeat,
    }),
    ...(source !== undefined && { source }),
    ...(isNewer(['assigneeId']) && {
      assigneeId: assigneeId !== null && member(assigneeId) ? assigneeId : null,
    }),
    ...(isNewer(['trashedAt']) && { trashedAt: null, trashToken: null }),
  };
}

const changedFields = (
  { isNewer, hasSchedule, source }: Join,
  before: Task,
): readonly string[] => [
  ...[...single, 'assigneeId', 'reminders', 'trashedAt'].filter((field) =>
    isNewer([field]),
  ),
  ...(hasSchedule ? schedule : []),
  ...(source !== undefined &&
  (isNewer(['source']) || !isSame(source, before.source))
    ? ['source']
    : []),
];

/**
 * Joins the state of the device and the state of the server.
 *
 * The deadline, the repeat, the occurrence and the state are one group. So the
 * next date of a repeating to-do comes from one side and is never counted again.
 */
export function mergeReturnedTask(
  returned: ReturnedTask,
  held: HeldTask | null,
  ctx: ReturnContext,
): TaskMerge {
  if (held === null && returned.knownFor > deletionKnownFor)
    return { kind: 'expired' };
  if (returned.revision > returnedRevisionLimit) return { kind: 'refused' };
  const before = held?.task ?? newTask(returned, ctx);
  const join = joinOf(returned, held, before, ctx);
  const next = joinedTask(returned, before, join, ctx);
  const knowsMore = held === null || isLost(returned, held);
  const [reminders, others] = join.isNewer(['reminders'])
    ? [returned.reminders, before.reminders]
    : [before.reminders, knowsMore ? returned.reminders : []];
  const merged: Task = {
    ...next,
    reminders: mergedReminders(reminders, others, next.due),
  };
  if (!validTask(merged, ctx.member)) return { kind: 'refused' };
  const changed = changedFields(join, before);
  // A device that knew less can hold completions that were taken back later.
  const { added, removed } =
    knowsMore && returned.revision >= (held?.knownRevision ?? 0)
      ? mergedCompletions(returned, held, merged, join.hasSchedule, ctx)
      : { added: [], removed: [] };
  // The return of a device that knew more is recorded, also when each value is
  // equal. Without that, an older device that comes later would look newer.
  const isRecorded =
    held === null ||
    changed.length + added.length + removed.length > 0 ||
    (knowsMore && returned.revision > held.knownRevision) ||
    !isSame(merged.reminders, inOrder(before.reminders));
  // One revision never names two states, so another state gets a new one.
  const isWhole =
    comparedParts.every((part) => isSame(merged[part], returned[part])) &&
    isSame(merged.reminders, inOrder(returned.reminders));
  const lowest = returned.revision + (isWhole ? 0 : 1);
  return {
    kind: 'merged',
    task: {
      ...merged,
      revision: isRecorded
        ? Math.max(held === null ? 0 : before.revision + 1, lowest)
        : before.revision,
    },
    changed,
    conflicts: conflictingTexts(returned, held),
    isRecorded,
    added,
    removed,
    filled: filledCompletions(returned, held, removed, ctx.accountId),
    edited: editedFields(before, merged, added, removed),
  };
}

/**
 * The fields that have another value because of an edit. A completion moves the
 * date and removes the checks, and taking it back does the opposite.
 */
function editedFields(
  before: Task,
  after: Task,
  added: readonly TaskCompletion[],
  removed: readonly TaskCompletion[],
): readonly ('due' | 'description')[] {
  const wordsOf = ({ description }: Task) =>
    uncheckSteps(description).description;
  const isMoved =
    added.length > 0 || removed.some(({ due }) => isSame(due, after.due));
  const hasOtherChecksOnly =
    added.length + removed.length > 0 && wordsOf(before) === wordsOf(after);
  return [
    ...(isMoved || isSame(before.due, after.due) ? [] : ['due' as const]),
    ...(hasOtherChecksOnly || before.description === after.description
      ? []
      : ['description' as const]),
  ];
}

/**
 * An older app gives a completion back without the checks of its steps. A new
 * row names its sender, so only the same person can fill them in later.
 */
function filledCompletions(
  returned: ReturnedTask,
  held: HeldTask | null,
  removed: readonly TaskCompletion[],
  accountId: string,
): readonly TaskCompletion[] {
  const sent = new Map(returned.completions.map((row) => [row.id, row]));
  return (held?.completions ?? []).flatMap((row) => {
    const checkedSteps = sent.get(row.id)?.checkedSteps;
    return checkedSteps &&
      !row.checkedSteps &&
      row.completedBy === accountId &&
      held?.returnedCompletions.has(row.id) &&
      !removed.includes(row)
      ? [{ ...row, checkedSteps }]
      : [];
  });
}

/**
 * The completions that the to-do gets and loses.
 *
 * A to-do that stays open on the date of the server gets no completion of that
 * date or of a later one, or a date would be completed two times. A device that
 * knows more than the ones before it also takes back their completions that it
 * does not have. The completion of a completed to-do stays when the device sends
 * no other one for that date, because no list shows such a to-do without it.
 */
function mergedCompletions(
  returned: ReturnedTask,
  before: HeldTask | null,
  task: Task,
  hasSchedule: boolean,
  ctx: ReturnContext,
): Pick<Extract<TaskMerge, { kind: 'merged' }>, 'added' | 'removed'> {
  const isOfOpen = (occurrenceId: string) =>
    task.state === 'open' && occurrenceId === task.occurrenceId;
  const isAhead = (due: TaskCompletion['due']) =>
    !hasSchedule &&
    task.state === 'open' &&
    task.due !== null &&
    due !== null &&
    due.date >= task.due.date;
  const sentIds = new Set(returned.completions.map(({ id }) => id));
  const sentOccurrences = new Set(
    returned.completions.map(({ occurrenceId }) => occurrenceId),
  );
  const reopened = new Set(returned.reopened.filter((id) => !sentIds.has(id)));
  const knownAt = ctx.now.getTime() - returned.knownFor;
  const knowsMore = before !== null && returned.revision > before.knownRevision;
  const isTakenBack = ({ id, occurrenceId, completedAt }: TaskCompletion) => {
    const isReplaced = sentOccurrences.has(occurrenceId);
    if (
      task.state === 'completed' &&
      occurrenceId === task.occurrenceId &&
      !isReplaced
    )
      return false;
    if (knowsMore && !sentIds.has(id) && before.returnedCompletions.has(id))
      return (
        isReplaced || returned.completions.length < returnedCompletionLimit
      );
    return (
      hasSchedule &&
      (isOfOpen(occurrenceId) ||
        (reopened.has(id) && Date.parse(completedAt) <= knownAt))
    );
  };
  const held = before?.completions ?? [];
  const removed = held.filter(isTakenBack);
  const rows = held.filter((row) => !removed.includes(row));
  const added: TaskCompletion[] = [];
  for (const sent of returned.completions) {
    const { id, occurrenceId, due, completedAt, checkedSteps } = sent;
    const isKnown = rows.some(
      (row) =>
        row.id === id ||
        row.occurrenceId === occurrenceId ||
        (!sentIds.has(row.id) && due !== null && row.due?.date === due.date),
    );
    if (isKnown || isOfOpen(occurrenceId) || isAhead(due)) continue;
    const row: TaskCompletion = {
      id,
      workspaceId: ctx.workspaceId,
      taskId: returned.id,
      occurrenceId,
      due,
      completedAt: earlier(completedAt, ctx.now),
      completedBy: ctx.accountId,
      ...(checkedSteps && { checkedSteps }),
    };
    rows.push(row);
    added.push(row);
  }
  return { added, removed };
}

const earlier = (time: string, now: Date): string =>
  Date.parse(time) > now.getTime() ? now.toISOString() : time;
