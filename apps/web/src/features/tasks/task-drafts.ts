/** What the list needs for the words that nobody saved, in one file to load. */
import type { Workspace } from '@tidynotebook/api-client';
import type { WorkspaceRecoveryNotice } from '../../lib/workspace-recovery.ts';
import { keepDeletedWords, type TaskWordsStore } from './lost-task-words.ts';
import { restoreLines } from './kept-tasks.ts';
import { taskOwner, type TaskPlace } from './unsaved-tasks.ts';

export { watchClosedTabs } from '../../lib/task-words.ts';
export { openNewTask, openRowDraft } from './kept-row-draft.ts';
export { keepTasksHere } from './kept-tasks.ts';

/** Gives back the words of closed pages. A list does this when it opens. */
export async function restoreWords({
  store,
  accountId,
  workspaceId,
  workspaces,
  show,
}: TaskPlace & {
  readonly store: TaskWordsStore;
  readonly workspaces: readonly Workspace[];
  readonly show: ((notice: WorkspaceRecoveryNotice) => void) | undefined;
}): Promise<void> {
  try {
    await restoreLines({ accountId, workspaceId }, async (target) => {
      const { tasks, queue } = await store.tasks.readView(accountId, target);
      return new Set([
        ...tasks.map(({ id }) => id),
        ...queue.flatMap(({ command }) =>
          command.operation === 'createTask' ? [command.body.id] : [],
        ),
      ]);
    });
    const workspace = workspaces.find((one) => one.workspaceId === workspaceId);
    if (!workspace) return;
    const place = { store, accountId, workspace, workspaces };
    const notice = await keepDeletedWords(place);
    if (notice && taskOwner() === accountId) show?.(notice);
  } catch {
    // The words stay on this device, and the next list tries again.
  }
}
