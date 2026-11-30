import type { Task, TaskFields, TaskReminder } from './model.ts';
import { validTask, reminderForOccurrence } from './model.ts';
import { actionsForRole, type Role } from '../identity/actor.ts';

export type TaskCommand =
  | {
      readonly kind: 'edit';
      readonly fields: Partial<TaskFields>;
      readonly seenRevision: number;
      readonly nextOccurrenceId?: string;
    }
  | { readonly kind: 'reorder'; readonly position: string }
  | { readonly kind: 'addReminder'; readonly reminder: TaskReminder }
  | { readonly kind: 'removeReminder'; readonly id: string }
  | { readonly kind: 'trash'; readonly trashToken: string }
  | { readonly kind: 'restore' }
  | { readonly kind: 'purge' };

export type TaskOutcome =
  | {
      readonly kind: 'applied';
      readonly task: Task;
      readonly changed: readonly string[];
      readonly conflicts: readonly (keyof TaskFields)[];
    }
  | {
      readonly kind: 'unchanged';
      readonly conflicts: readonly (keyof TaskFields)[];
    }
  | {
      readonly kind: 'refused';
      readonly reason: 'permission' | 'trashed' | 'invalid' | 'not_in_trash';
    }
  | { readonly kind: 'purged'; readonly taskId: string };

export interface TaskCommandContext {
  readonly role: Role;
  readonly at: string;
  readonly automaticId: string | null;
  readonly member: (id: string) => boolean;
  readonly fieldRevisions: Readonly<Partial<Record<keyof TaskFields, number>>>;
}

function applyChanges(
  task: Task,
  fields: Partial<Task>,
  changed: readonly string[],
  conflicts: readonly (keyof TaskFields)[],
  member: TaskCommandContext['member'],
): TaskOutcome {
  if (changed.length === 0) return { kind: 'unchanged', conflicts };
  const next = { ...task, ...fields, revision: task.revision + 1 };
  return validTask(next, member)
    ? { kind: 'applied', task: next, changed, conflicts }
    : { kind: 'refused', reason: 'invalid' };
}

function applyEdit(
  task: Task,
  command: Extract<TaskCommand, { kind: 'edit' }>,
  ctx: TaskCommandContext,
): TaskOutcome {
  const fields = { ...command.fields };
  const keys = [
    'title',
    'description',
    'due',
    'priority',
    'assigneeId',
    'repeat',
  ] as const;
  const conflicts: (keyof TaskFields)[] = [],
    changed: string[] = [];
  if (
    !Number.isSafeInteger(command.seenRevision) ||
    command.seenRevision < 1 ||
    command.seenRevision > task.revision
  )
    return { kind: 'refused', reason: 'invalid' };
  for (const key of keys) {
    if (!(key in fields)) continue;
    if ((ctx.fieldRevisions[key] ?? 0) > command.seenRevision) {
      conflicts.push(key);
      delete fields[key];
    } else if (JSON.stringify(task[key]) === JSON.stringify(fields[key]))
      delete fields[key];
    else changed.push(key);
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
  if (changed.includes('due') && (task.repeat || fields.repeat)) {
    if (
      !command.nextOccurrenceId ||
      command.nextOccurrenceId === task.occurrenceId
    )
      return { kind: 'refused', reason: 'invalid' };
    return applyChanges(
      task,
      { ...fields, ...automatic, occurrenceId: command.nextOccurrenceId },
      [...changed, 'occurrenceId'],
      conflicts,
      ctx.member,
    );
  }
  return applyChanges(
    task,
    { ...fields, ...automatic },
    changed,
    conflicts,
    ctx.member,
  );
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
    case 'reorder':
      return !command.position
        ? { kind: 'refused', reason: 'invalid' }
        : command.position === task.position
          ? unchanged
          : apply({ position: command.position });
    case 'addReminder':
      if (!reminderForOccurrence(command.reminder, task.occurrenceId))
        return { kind: 'refused', reason: 'invalid' };
      return apply({ reminders: [...task.reminders, command.reminder] });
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
  }
}
