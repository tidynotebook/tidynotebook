import type { TaskQueueEntry } from '@tidynotebook/sync';

/** What Needs attention says about one task change, with its typed words. */
export function taskChangeWords({
  command,
  conflicts,
  failed,
}: Pick<TaskQueueEntry, 'command' | 'conflicts' | 'failed'>): {
  readonly title: string;
  readonly description: string | null;
  readonly cause: string;
} {
  const typed =
    command.operation === 'createTask'
      ? command.body
      : command.operation === 'updateTask' &&
          command.body.command.kind === 'edit'
        ? command.body.command.fields
        : {};
  return {
    title: typed.title ?? 'Task change',
    description: typed.description || null,
    cause: conflicts.length
      ? 'These fields changed on another device: ' + conflicts.join(', ') + '.'
      : failed
        ? 'The server could not process this change after several tries.'
        : 'The task could not accept this change.',
  };
}
