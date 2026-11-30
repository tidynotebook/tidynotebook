import type { applyPendingTasks } from './pending-commands.ts';

export async function tasksWithPending(
  ...args: Parameters<typeof applyPendingTasks>
) {
  const [tasks, completions, queue] = args;
  if (!queue.some((entry) => entry.refusal === null))
    return { tasks, completions };
  return (await import('./pending-commands.ts')).applyPendingTasks(...args);
}
