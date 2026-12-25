import { generateUUID, type Role } from '@tidynotebook/core';
import type {
  LocalStore,
  QueuedTaskCommand,
  TaskQueueEntry,
} from '@tidynotebook/sync';
import { currentTasks } from '../tasks/current-tasks.ts';
import type { ShownTask } from '../tasks/pending.ts';
import { mergeLines } from './merge-lines.ts';

/** The most characters that the server accepts in a description. */
const longestDescription = 10_000;

/** Says why the change does not fit in the newest description. */
function lostWords(line: string | null) {
  if (line === null) return 'The description changed in too many places';
  return line.trim()
    ? `This line changed or is gone: "${line.trim()}"`
    : 'An empty line changed or is gone';
}

/**
 * Puts the changed lines of the description in the newest one. Answers why
 * the change does not fit any more, and then changes nothing.
 */
function rebase(
  command: QueuedTaskCommand,
  { description, startDescription }: ShownTask,
) {
  if (command.operation !== 'updateTask' || command.before === undefined)
    return undefined;
  const change = command.body.command;
  if (change.kind !== 'edit' || change.fields.description === undefined)
    return undefined;
  const merged = mergeLines(
    command.before,
    change.fields.description,
    description,
    command.start,
  );
  if ('lost' in merged) return lostWords(merged.lost);
  if (merged.text.length > longestDescription)
    return 'The description is too long with this change';
  change.fields.description = merged.text;
  command.before = description;
  delete command.start;
  if (startDescription !== undefined) command.start = startDescription;
  return undefined;
}

/**
 * Sends a refused task change again. A change that the server failed to
 * process keeps its identity, because the server can hold it already. Any
 * other one goes last, so it names the revision after every waiting change.
 * Answers what the person must know when the change does not fit any more.
 */
export async function applyTaskAgain(
  store: Pick<LocalStore, 'tasks'>,
  accountId: string,
  workspaceId: string,
  role: Role | undefined,
  { mutationId, command, failed }: TaskQueueEntry,
): Promise<{ readonly mutationId: string; readonly message?: string }> {
  const copy: QueuedTaskCommand = structuredClone(command);
  let counted: readonly string[] | undefined;
  if (failed === undefined) {
    copy.body.mutationId = generateUUID();
    if ('taskId' in copy) {
      const tasks = await currentTasks({
        store,
        accountId,
        workspaceId,
        role: role ?? 'viewer',
        zoneOf: () => 'UTC',
      });
      const current = tasks.find((task) => task.id === copy.taskId);
      if (current) {
        const lost = rebase(copy, current);
        if (lost !== undefined)
          return {
            mutationId,
            message: `${lost}. Nothing was applied. Open the task to change it.`,
          };
        copy.body.seenRevision = current.revision;
        counted = current.counted ?? [];
      }
    }
  }
  await store.tasks.resolve(accountId, workspaceId, mutationId, copy, counted);
  return {
    mutationId: failed === undefined ? copy.body.mutationId : mutationId,
  };
}
