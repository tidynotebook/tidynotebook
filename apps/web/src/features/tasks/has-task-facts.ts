import type { Task, TaskCompletion } from '@tidynotebook/core';
import { stepCountOf } from '../../lib/task-step-count.ts';
import { sourceAddress } from './source-link.ts';

/** Whether a row shows a line of facts below the words of its task. */
export function hasTaskFacts(task: Task, completion?: TaskCompletion): boolean {
  return (
    (completion ?? task).due !== null ||
    task.repeat !== null ||
    task.reminders.length > 0 ||
    stepCountOf(task, completion).total > 0 ||
    sourceAddress(task.source?.url) !== null
  );
}
