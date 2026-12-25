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

/** What the waiting changes did before a reopen, by their sequence. */
function createHistory(done: ReadonlyMap<string, TaskCompletion>) {
  const completed = new Map<string, number>();
  const dueEdits = new Map<string, number>();
  const descriptionEdits = new Map<string, number>();
  const sequenceOf = ({ id }: TaskCompletion) => completed.get(id) ?? 0;
  return {
    complete({ id }: TaskCompletion, sequence: number) {
      completed.set(id, sequence);
    },
    edit(before: Task, after: Task, sequence: number) {
      if (
        before.due?.date !== after.due?.date ||
        before.due?.time !== after.due?.time
      )
        dueEdits.set(after.id, sequence);
      if (before.description !== after.description)
        descriptionEdits.set(after.id, sequence);
    },
    /** The last completion of a task, and what an edit after it changed. */
    latest(taskId: string) {
      const [completion = null] = [...done.values()]
        .filter((item) => item.taskId === taskId)
        .sort(
          (a, b) =>
            sequenceOf(b) - sequenceOf(a) ||
            b.completedAt.localeCompare(a.completedAt) ||
            b.id.localeCompare(a.id),
        );
      const after = completion ? sequenceOf(completion) : 0;
      return {
        completion,
        edited: {
          due: (dueEdits.get(taskId) ?? 0) > after,
          // The queue does not know the saved edits after a completion that is
          // not in it. The numbers of the checks can then name other steps.
          description:
            after === 0 || (descriptionEdits.get(taskId) ?? 0) > after,
        },
      };
    },
  };
}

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
  const history = createHistory(done);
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
        const before = byId.get(task.id);
        if ((before?.revision ?? 0) > task.revision) continue;
        byId.set(task.id, task);
        if (accepted.kind === 'completed') {
          done.set(accepted.completion.id, accepted.completion);
          history.complete(accepted.completion, sequence);
        } else if (before) history.edit(before, task, sequence);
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
          const { completion, edited } = history.latest(task.id);
          return reopenTask(
            task,
            completion,
            command.body.completionId,
            role,
            edited,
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
    if (result.kind === 'applied') history.edit(task, result.task, sequence);
    if (result.kind === 'completed') {
      done.set(result.completion.id, result.completion);
      history.complete(result.completion, sequence);
    }
    if (result.kind === 'reopened') done.delete(result.completionId);
    if (result.kind === 'purged') purge(task.id);
  }
  return { tasks: [...byId.values()], completions: [...done.values()] };
}
