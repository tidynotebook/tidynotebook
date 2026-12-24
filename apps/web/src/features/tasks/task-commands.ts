/**
 * The changes that a task list writes to this device. Each one goes to the
 * queue of the workspace of its task, which can be another workspace than the
 * one on the page.
 *
 * The ports are injected, so a unit test drives the queue.
 */
import { generateUUID, type Role, type Task } from '@tidynotebook/core';
import type {
  CreateTaskInput,
  UpdateTaskInput,
} from '@tidynotebook/api-client';
import type { QueuedTaskCommand } from '@tidynotebook/sync';

export type TaskCommandPorts = {
  readonly deviceId: string;
  readonly roles: ReadonlyMap<string, Role>;
  /** Writes to the queue, or `null` while no store is open. */
  readonly enqueue:
    | ((workspaceId: string, command: QueuedTaskCommand) => Promise<unknown>)
    | null;
};

export type TaskCommands = ReturnType<typeof createTaskCommands>;

export function createTaskCommands({
  deviceId,
  roles,
  enqueue,
}: TaskCommandPorts) {
  const ids = (mutationId = generateUUID()) => ({ mutationId, deviceId });

  /** The role that can write to a workspace, or `null` for a reader. */
  function writerRole(workspaceId: string) {
    const role = roles.get(workspaceId);
    return !role || role === 'viewer' ? null : role;
  }

  async function write(workspaceId: string, command: QueuedTaskCommand) {
    const role = writerRole(workspaceId);
    if (!enqueue || !role) throw new Error('This workspace is read only.');
    await enqueue(workspaceId, command);
    return role;
  }

  function update(
    task: Task,
    command: UpdateTaskInput['command'],
    seenRevision = task.revision,
  ) {
    return write(task.workspaceId, {
      operation: 'updateTask',
      taskId: task.id,
      body: { ...ids(), seenRevision, command },
    });
  }

  return {
    ids,
    readOnly: (task: Task) => writerRole(task.workspaceId) === null,
    create: (workspaceId: string, body: CreateTaskInput) =>
      write(workspaceId, { operation: 'createTask', body }),
    update,
    complete: (task: Task, completionId: string, mutationId: string) =>
      write(task.workspaceId, {
        operation: 'completeTask',
        taskId: task.id,
        body: {
          ...ids(mutationId),
          seenRevision: task.revision,
          completionId,
          occurrenceId: task.occurrenceId,
        },
      }),
    reopen: (task: Task, completionId: string, mutationId?: string) =>
      write(task.workspaceId, {
        operation: 'reopenTask',
        taskId: task.id,
        body: { ...ids(mutationId), seenRevision: task.revision, completionId },
      }),
    trash: (task: Task) =>
      write(task.workspaceId, {
        operation: 'trashTask',
        taskId: task.id,
        body: {
          ...ids(),
          seenRevision: task.revision,
          trashToken: generateUUID(),
        },
      }),
    restore: (task: Task, seenRevision: number) =>
      write(task.workspaceId, {
        operation: 'restoreTask',
        taskId: task.id,
        body: { ...ids(), seenRevision },
      }),
  };
}
