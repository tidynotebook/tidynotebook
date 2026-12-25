import type { Task, TaskFields, TaskReminder } from './model.ts';
import { reminderForOccurrence, rebindAbsoluteReminders } from './model.ts';
import { validTask } from './valid-task.ts';
import { actionsForRole, type Role } from '../identity/actor.ts';

export type TaskSourceChange = {
  readonly url?: string | null;
  readonly key?: string | null;
} | null;
export type TaskEditField = keyof TaskFields | 'source' | 'reminders';
export type TaskReminderSetting =
  | { readonly kind: 'automatic' }
  | { readonly kind: 'relative'; readonly minutes: number }
  | { readonly kind: 'absolute'; readonly date: string; readonly time: string };

export type TaskCommand =
  | {
      readonly kind: 'edit';
      readonly fields: Partial<TaskFields> & {
        readonly source?: TaskSourceChange;
      };
      readonly seenRevision?: number | undefined;
      readonly nextOccurrenceId?: string;
    }
  | { readonly kind: 'addReminder'; readonly reminder: TaskReminder }
  | {
      readonly kind: 'setReminder';
      readonly id: string;
      readonly replaceId?: string | undefined;
      readonly reminder: TaskReminderSetting;
      readonly seenRevision?: number | undefined;
    }
  | { readonly kind: 'removeReminder'; readonly id: string }
  | { readonly kind: 'trash'; readonly trashToken: string }
  | { readonly kind: 'restore' }
  | { readonly kind: 'purge' };

export type TaskOutcome =
  | {
      readonly kind: 'applied';
      readonly task: Task;
      readonly changed: readonly string[];
      readonly conflicts: readonly TaskEditField[];
    }
  | {
      readonly kind: 'unchanged';
      readonly conflicts: readonly TaskEditField[];
    }
  | {
      readonly kind: 'refused';
      readonly reason:
        | 'permission'
        | 'trashed'
        | 'invalid'
        | 'not_in_trash'
        | 'source_key_owner'
        | 'reminder_not_found';
    }
  | { readonly kind: 'purged'; readonly taskId: string };

export interface TaskCommandContext {
  readonly role: Role;
  readonly at: string;
  readonly automaticId: string | null;
  readonly member: (id: string) => boolean;
  readonly fieldRevisions: Readonly<Partial<Record<TaskEditField, number>>>;
  readonly mutationId?: string;
  readonly sourceClientId?: string | undefined;
}

function applyChanges(
  task: Task,
  fields: Partial<Task>,
  changed: readonly string[],
  conflicts: readonly TaskEditField[],
  member: TaskCommandContext['member'],
): TaskOutcome {
  if (changed.length === 0) return { kind: 'unchanged', conflicts };
  const next = { ...task, ...fields, revision: task.revision + 1 };
  return validTask(next, member)
    ? { kind: 'applied', task: next, changed, conflicts }
    : { kind: 'refused', reason: 'invalid' };
}

function revisedSource(
  current: Task['source'],
  change: TaskSourceChange,
  clientId: string | undefined,
): Task['source'] {
  if (change === null) return null;
  const url = change.url === undefined ? (current?.url ?? null) : change.url;
  const key = change.key === undefined ? (current?.key ?? null) : change.key;
  return url === null && key === null
    ? null
    : {
        url,
        key,
        clientId:
          key && !current?.key
            ? (clientId ?? current?.clientId ?? null)
            : (current?.clientId ?? clientId ?? null),
      };
}

function applyEdit(
  task: Task,
  command: Extract<TaskCommand, { kind: 'edit' }>,
  ctx: TaskCommandContext,
): TaskOutcome {
  const { source: sourceChange, ...fields } = command.fields;
  const keys = [
    'title',
    'description',
    'due',
    'priority',
    'assigneeId',
    'repeat',
  ] as const;
  const conflicts: TaskEditField[] = [],
    changed: string[] = [];
  if (
    command.seenRevision !== undefined &&
    (!Number.isSafeInteger(command.seenRevision) ||
      command.seenRevision < 1 ||
      command.seenRevision > task.revision)
  )
    return { kind: 'refused', reason: 'invalid' };
  const seenRevision = command.seenRevision ?? task.revision;
  for (const key of keys) {
    if (!(key in fields)) continue;
    if ((ctx.fieldRevisions[key] ?? 0) > seenRevision) {
      conflicts.push(key);
      delete fields[key];
    } else if (JSON.stringify(task[key]) === JSON.stringify(fields[key]))
      delete fields[key];
    else changed.push(key);
  }
  let source: Pick<Partial<Task>, 'source'> = {};
  if (sourceChange !== undefined) {
    if ((ctx.fieldRevisions.source ?? 0) > seenRevision)
      conflicts.push('source');
    else {
      const next = revisedSource(task.source, sourceChange, ctx.sourceClientId);
      if (
        task.source?.key &&
        task.source.clientId &&
        ctx.sourceClientId !== undefined &&
        ctx.sourceClientId !== task.source.clientId &&
        task.source.key !== next?.key
      )
        return { kind: 'refused', reason: 'source_key_owner' };
      if (
        task.source?.url !== next?.url ||
        task.source?.key !== next?.key ||
        task.source?.clientId !== next?.clientId
      ) {
        source = { source: next };
        changed.push('source');
      }
    }
  }
  const automatic =
    fields.due?.time && !task.due?.time && ctx.automaticId
      ? {
          reminders: [
            ...task.reminders,
            { kind: 'automatic' as const, id: ctx.automaticId },
          ],
        }
      : {};
  if (automatic.reminders) changed.push('reminders');
  const repeating = task.repeat || fields.repeat;
  // An advanced occurrence can remain after someone turns off repeat.
  const advancing = task.state === 'open' && task.occurrenceId[14] === '5';
  const nextOccurrenceId =
    command.nextOccurrenceId ?? (repeating ? ctx.mutationId : undefined);
  if (
    changed.includes('due') &&
    (repeating || (advancing && nextOccurrenceId))
  ) {
    if (!nextOccurrenceId || nextOccurrenceId === task.occurrenceId)
      return { kind: 'refused', reason: 'invalid' };
    const currentReminders = automatic.reminders ?? task.reminders;
    const reminders = repeating
      ? currentReminders
      : rebindAbsoluteReminders(
          currentReminders,
          task.occurrenceId,
          nextOccurrenceId,
        );
    if (reminders !== currentReminders && !automatic.reminders)
      changed.push('reminders');
    return applyChanges(
      task,
      {
        ...fields,
        ...source,
        reminders,
        occurrenceId: nextOccurrenceId,
      },
      [...changed, 'occurrenceId'],
      conflicts,
      ctx.member,
    );
  }
  return applyChanges(
    task,
    { ...fields, ...source, ...automatic },
    changed,
    conflicts,
    ctx.member,
  );
}

function setReminder(
  task: Task,
  command: Extract<TaskCommand, { kind: 'setReminder' }>,
  ctx: TaskCommandContext,
): TaskOutcome {
  const { seenRevision, replaceId, reminder } = command;
  if (
    seenRevision !== undefined &&
    (seenRevision < 1 ||
      seenRevision > task.revision ||
      !Number.isSafeInteger(seenRevision))
  )
    return { kind: 'refused', reason: 'invalid' };
  if (
    seenRevision !== undefined &&
    (ctx.fieldRevisions.reminders ?? 0) > seenRevision
  )
    return { kind: 'unchanged', conflicts: ['reminders'] };
  if (
    replaceId !== undefined &&
    !task.reminders.some((entry) => entry.id === replaceId)
  )
    return { kind: 'refused', reason: 'reminder_not_found' };
  const changed: TaskReminder =
    reminder.kind === 'absolute'
      ? {
          ...reminder,
          id: command.id,
          occurrenceId: task.occurrenceId,
          spent: false,
        }
      : { ...reminder, id: command.id };
  const reminders = [
    ...task.reminders.filter((entry) => entry.id !== replaceId),
    changed,
  ];
  return applyChanges(task, { reminders }, ['reminders'], [], ctx.member);
}

export function applyTaskCommand(
  task: Task,
  command: TaskCommand,
  ctx: TaskCommandContext,
): TaskOutcome {
  const actions = actionsForRole(ctx.role);
  if (!actions.includes(command.kind === 'purge' ? 'purge' : 'write'))
    return { kind: 'refused', reason: 'permission' };
  const unchanged = { kind: 'unchanged', conflicts: [] } as const;
  if (task.trashedAt && !['trash', 'restore', 'purge'].includes(command.kind))
    return { kind: 'refused', reason: 'trashed' };
  const apply = (change: Partial<Task>) =>
    applyChanges(task, change, Object.keys(change), [], ctx.member);
  switch (command.kind) {
    case 'edit':
      return applyEdit(task, command, ctx);
    case 'addReminder':
      if (!reminderForOccurrence(command.reminder, task.occurrenceId))
        return { kind: 'refused', reason: 'invalid' };
      return apply({ reminders: [...task.reminders, command.reminder] });
    case 'setReminder':
      return setReminder(task, command, ctx);
    case 'removeReminder':
      return task.reminders.some((r) => r.id === command.id)
        ? apply({
            reminders: task.reminders.filter((r) => r.id !== command.id),
          })
        : unchanged;
    case 'trash':
      return task.trashedAt
        ? unchanged
        : apply({ trashedAt: ctx.at, trashToken: command.trashToken });
    case 'restore':
      return task.trashedAt
        ? apply({ trashedAt: null, trashToken: null })
        : unchanged;
    case 'purge':
      return task.trashedAt
        ? { kind: 'purged', taskId: task.id }
        : { kind: 'refused', reason: 'not_in_trash' };
    default:
      // The offline queue can contain commands from earlier versions.
      return { kind: 'refused', reason: 'invalid' };
  }
}
