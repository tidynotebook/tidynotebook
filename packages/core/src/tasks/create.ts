import {
  reminderForOccurrence,
  type Task,
  type TaskFields,
  type TaskReminder,
} from './model.ts';
import { validTask } from './valid-task.ts';
import { actionsForRole, type Role } from '../identity/actor.ts';

export interface CreateTask extends Partial<Omit<TaskFields, 'title'>> {
  readonly id: string;
  readonly occurrenceId: string;
  readonly title: string;
  readonly position: string;
  readonly reminders?: readonly TaskReminder[];
  readonly source?: { readonly url?: string; readonly key?: string };
}
export function createTask(
  command: CreateTask,
  context: {
    readonly workspaceId: string;
    readonly accountId: string;
    readonly grantId: string | null;
    readonly clientId: string | null;
    readonly role: Role;
    readonly member: (id: string) => boolean;
    readonly automaticId: string | null;
    readonly automaticMinutes?: number | null;
  },
) {
  if (!actionsForRole(context.role).includes('write'))
    return { kind: 'refused', reason: 'permission' } as const;
  const reminders = [...(command.reminders ?? [])];
  if (
    !reminders.every((reminder) =>
      reminderForOccurrence(reminder, command.occurrenceId),
    )
  )
    return { kind: 'refused', reason: 'invalid' } as const;
  // A relative reminder at the automatic offset already alerts at that time.
  if (
    command.due?.time &&
    context.automaticId &&
    !reminders.some(
      (r) =>
        r.kind === 'automatic' ||
        (r.kind === 'relative' && r.minutes === context.automaticMinutes),
    )
  )
    reminders.push({ kind: 'automatic', id: context.automaticId });
  const task: Task = {
    id: command.id,
    occurrenceId: command.occurrenceId,
    title: command.title,
    position: command.position,
    description: command.description ?? '',
    due: command.due ?? null,
    priority: command.priority ?? 4,
    repeat: command.repeat ?? null,
    assigneeId:
      command.assigneeId === undefined ? context.accountId : command.assigneeId,
    workspaceId: context.workspaceId,
    createdBy: context.accountId,
    createdByGrant: context.grantId,
    source: command.source
      ? {
          url: command.source.url ?? null,
          key: command.source.key ?? null,
          clientId: context.clientId,
        }
      : null,
    revision: 1,
    state: 'open',
    trashedAt: null,
    trashToken: null,
    reminders,
  };
  return validTask(task, context.member)
    ? ({ kind: 'created', task } as const)
    : ({ kind: 'refused', reason: 'invalid' } as const);
}
