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
import type { ShownTask } from './pending.ts';

export type TaskCommandPorts = {
  readonly deviceId: string;
  readonly roles: ReadonlyMap<string, Role>;
  /** Writes to the queue, or `null` while no store is open. */
  readonly enqueue:
    | ((
        workspaceId: string,
        command: QueuedTaskCommand,
        follows?: string,
        counted?: readonly string[],
      ) => Promise<unknown>)
    | null;
};

type CommandLink = {
  readonly mutationId?: string;
  /** The mutation ID of the change that this one takes back. */
  readonly follows?: string;
};

/** The first ID of each occurrence that a change of this page renamed. */
const firstIds = new Map<string, string>();

/**
 * The ID of the occurrence before the changes of this page. A new date renames
 * it, and the list can still show the earlier ID when the next press comes.
 */
export const occurrenceOf = ({ occurrenceId }: Pick<Task, 'occurrenceId'>) =>
  firstIds.get(occurrenceId) ?? occurrenceId;

function rememberRename(task: Task, command: UpdateTaskInput['command']) {
  if (command.kind !== 'edit' || !command.nextOccurrenceId) return;
  // The ID of an occurrence that a completion made has the version 5.
  if (task.repeat || command.fields.repeat || task.occurrenceId[14] === '5')
    firstIds.set(command.nextOccurrenceId, occurrenceOf(task));
}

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

  async function write(
    workspaceId: string,
    command: QueuedTaskCommand,
    follows?: string,
    counted?: readonly string[],
  ) {
    const role = writerRole(workspaceId);
    if (!enqueue || !role) throw new Error('This workspace is read only.');
    await enqueue(workspaceId, command, follows, counted);
    return role;
  }

  /** Changes a task. `task` is the copy that the person saw. */
  async function update(
    task: ShownTask,
    command: UpdateTaskInput['command'],
    { mutationId, follows }: CommandLink = {},
  ) {
    const role = await write(
      task.workspaceId,
      {
        operation: 'updateTask',
        taskId: task.id,
        body: { ...ids(mutationId), seenRevision: task.revision, command },
        ...(command.kind === 'edit' &&
          command.fields.description !== undefined && {
            before: task.description,
            ...(task.startDescription !== undefined && {
              start: task.startDescription,
            }),
          }),
      },
      follows,
      task.counted ?? [],
    );
    rememberRename(task, command);
    return role;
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
    trash: (task: Task, mutationId?: string) =>
      write(task.workspaceId, {
        operation: 'trashTask',
        taskId: task.id,
        body: {
          ...ids(mutationId),
          seenRevision: task.revision,
          trashToken: generateUUID(),
        },
      }),
    /**
     * Takes back the move to Trash with the mutation ID `follows`. The server
     * refuses it when the task changed after that move.
     */
    restore: (task: Task, follows: string) =>
      write(
        task.workspaceId,
        {
          operation: 'restoreTask',
          taskId: task.id,
          body: {
            ...ids(),
            seenRevision: task.revision,
            requireCurrentRevision: true,
          },
        },
        follows,
      ),
  };
}
