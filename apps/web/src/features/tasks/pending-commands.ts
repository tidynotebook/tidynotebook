import {
  applyTaskCommand,
  completeTask,
  createTask,
  emptyTaskTrash,
  floatingTimeAt,
  reopenTask,
} from '@tidynotebook/core';
import { type Role, type Task, type TaskCompletion } from '@tidynotebook/core';
import type { QueuedTaskCommand, TaskQueueEntry } from '@tidynotebook/sync';
import type { ShownTask } from './pending.ts';

/**
 * The queued changes that the screen shows. A change that waits in Needs
 * attention is not one of them, so an undo of it has nothing to take back.
 */
function shown(entries: readonly TaskQueueEntry[]) {
  const refused = new Set(
    entries.flatMap(({ mutationId, refusal }) =>
      refusal === null ? [] : [mutationId],
    ),
  );
  return entries.filter(
    ({ mutationId, follows = '' }) =>
      !refused.has(mutationId) && !refused.has(follows),
  );
}

/** The revision of a task after one more waiting change. */
const countOf = (
  { revision, counted = [] }: ShownTask,
  mutationId: string,
) => ({
  revision: revision + 1,
  counted: [...counted, mutationId],
});

/** The description before the first waiting change of it. */
function startOf({ startDescription }: ShownTask, command: QueuedTaskCommand) {
  const start =
    startDescription ??
    (command.operation === 'updateTask'
      ? (command.start ?? command.before)
      : undefined);
  return start === undefined ? {} : { startDescription: start };
}

export function applyPendingTasks(
  tasks: readonly Task[],
  completions: readonly TaskCompletion[],
  entries: readonly TaskQueueEntry[],
  accountId: string,
  workspaceId: string,
  role: Role,
  zoneOf: (task: Task) => string,
  instant: number,
) {
  const byId = new Map<string, ShownTask>(tasks.map((task) => [task.id, task]));
  const done = new Map(completions.map((item) => [item.id, item]));
  const pendingCompletions = new Map<string, number>();
  const editedDeadlineOccurrences = new Map<string, string>();
  const at = new Date(instant).toISOString();
  const member = () => true;
  const purge = (id: string) => {
    byId.delete(id);
    for (const completion of done.values())
      if (completion.taskId === id) done.delete(completion.id);
  };
  for (const entry of shown(entries)) {
    const { command, accepted, createdAt, sequence, mutationId } = entry;
    if (accepted) {
      if ('task' in accepted) {
        const task = accepted.task;
        if ((byId.get(task.id)?.revision ?? 0) > task.revision) continue;
        byId.set(task.id, task);
        if (accepted.kind === 'completed')
          done.set(accepted.completion.id, accepted.completion);
        if (accepted.kind === 'reopened') done.delete(accepted.completionId);
      } else if ('taskIds' in accepted) {
        for (const id of accepted.taskIds) purge(id);
      } else purge(accepted.taskId);
      continue;
    }
    if (command.operation === 'createTask') {
      if (byId.has(command.body.id)) continue;
      const outcome = createTask(command.body, {
        accountId,
        workspaceId,
        role,
        member,
        automaticId: null,
        grantId: null,
        clientId: null,
      });
      if (outcome.kind === 'created')
        byId.set(outcome.task.id, {
          ...outcome.task,
          ...(createdAt && { createdAt }),
        });
      continue;
    }
    if (command.operation === 'emptyTaskTrash') {
      const result = emptyTaskTrash(
        workspaceId,
        role,
        [...byId.values()],
        command.body.entries,
      );
      if (result.kind === 'purged') for (const id of result.taskIds) purge(id);
      continue;
    }
    const task = byId.get(command.taskId);
    if (!task) continue;
    const resolve = () => {
      switch (command.operation) {
        case 'completeTask':
          return completeTask(task, {
            ...command.body,
            accountId,
            role,
            at: createdAt ?? at,
            today: floatingTimeAt(instant, zoneOf(task)).date,
          });
        case 'reopenTask': {
          const last = [...done.values()]
            .filter((c) => c.taskId === task.id)
            .sort(
              (a, b) =>
                (pendingCompletions.get(b.id) ?? 0) -
                  (pendingCompletions.get(a.id) ?? 0) ||
                b.completedAt.localeCompare(a.completedAt) ||
                b.id.localeCompare(a.id),
            )[0];
          return reopenTask(
            task,
            last ?? null,
            command.body.completionId,
            role,
            editedDeadlineOccurrences.get(task.id) === task.occurrenceId,
          );
        }
        default: {
          const edit =
            command.operation === 'updateTask'
              ? command.body.command.kind === 'setReminder'
                ? {
                    kind: 'setReminder' as const,
                    id: command.body.mutationId,
                    replaceId: command.body.command.id,
                    reminder: command.body.command.reminder,
                  }
                : command.body.command
              : command.operation === 'trashTask'
                ? {
                    kind: 'trash' as const,
                    trashToken: command.body.trashToken,
                  }
                : command.operation === 'restoreTask'
                  ? { kind: 'restore' as const }
                  : { kind: 'purge' as const };
          // This edit names no revision, so the words stay on the screen when
          // the queue knows a newer revision than the feed brought.
          return applyTaskCommand(task, edit, {
            role,
            at,
            automaticId: null,
            member,
            fieldRevisions: {},
            mutationId: command.body.mutationId,
          });
        }
      }
    };
    const result = resolve();
    // The next change counts each waiting one. The queue corrects the count
    // when the server answers that a change did nothing.
    byId.set(task.id, {
      ...('task' in result ? result.task : task),
      ...countOf(task, mutationId),
      ...startOf(task, command),
    });
    if (
      result.kind === 'applied' &&
      (task.due?.date !== result.task.due?.date ||
        task.due?.time !== result.task.due?.time)
    )
      editedDeadlineOccurrences.set(task.id, result.task.occurrenceId);
    if (result.kind === 'completed') {
      done.set(result.completion.id, result.completion);
      pendingCompletions.set(result.completion.id, sequence);
    }
    if (result.kind === 'reopened') done.delete(result.completionId);
    if (result.kind === 'purged') purge(task.id);
  }
  return { tasks: [...byId.values()], completions: [...done.values()] };
}
