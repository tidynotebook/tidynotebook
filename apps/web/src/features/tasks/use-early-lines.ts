import { useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react';
import { floatingTimeAt } from '@tidynotebook/core';
import { useWorkspace, writeAccessIn } from '../../app/workspace.ts';
import { strandText } from './coming-task.ts';
import { editorsKey } from './editors-load.ts';
import {
  dropStrandedTasks,
  holdTask,
  isTaskPlace,
  strandTask,
  strandedTasks,
  wordsOfTasks,
  type UnsavedTask,
} from './unsaved-tasks.ts';
import type { TaskListModel } from './use-task-list.ts';

/** A line that the person ended with Enter in the small editor. */
export type WaitingLine = UnsavedTask & Required<Pick<UnsavedTask, 'ended'>>;

/** The day of a new task in this list, or nothing. */
export const dayOfList = (
  { add, list, view }: TaskListModel,
  instant: number,
): string =>
  add.date ||
  (list.id === 'today' ? floatingTimeAt(instant, view.zone).date : '');

/** The lines that wait for the store or for the code that saves them. */
export function useEarlyLines(page: TaskListModel) {
  const live = useRef<TaskListModel | null>(null);
  const waiting = useRef<WaitingLine[]>([]);
  const canCreate = !page.readOnly && !!page.view.store;

  async function flush(): Promise<void> {
    if (!waiting.current.length) return;
    const editors = canCreate ? await page.code.load() : null;
    if (editors) editors.saveLines(page, live, waiting.current.splice(0));
    else if (
      !live.current ||
      page.view.role === 'viewer' ||
      (canCreate && !live.current.add.open)
    ) {
      waiting.current.splice(0).forEach(strandTask);
      live.current?.settle(editorsKey);
    } else if (canCreate && waiting.current.length)
      page.fail(
        `Not added yet: ${wordsOfTasks(waiting.current)}. The task editor could not load. Check the connection and press Enter to try again.`,
        editorsKey,
      );
  }
  const newest = useRef(flush);
  useLayoutEffect(() => {
    live.current = page;
    newest.current = flush;
  });
  useEffect(
    () => () => {
      live.current = null;
      void newest.current();
    },
    [],
  );
  const { accountId, workspaceId, settle } = page;
  const { open } = page.add;
  const { state, showRecoveryNotice } = useWorkspace();
  /** The lines of an earlier add line, which ended with Enter. */
  const takeEnded = useEffectEvent(() => {
    const found = strandedTasks().filter(
      (task) =>
        isTaskPlace(task, { accountId, workspaceId }) &&
        (task.ended ?? task.again) &&
        writeAccessIn(state, task.target ?? workspaceId),
    );
    dropStrandedTasks(found);
    for (const { ended, again, ...task } of found)
      if (again) again();
      else if (ended) waitFor({ ...task, ended });
  });
  const settleCode = useEffectEvent(() => settle(editorsKey));
  useEffect(() => {
    if (open && canCreate) takeEnded();
    void newest.current();
    if (!open) settleCode();
  }, [canCreate, open, page.view.role]);

  const isRead = !!page.view.store && !page.view.loading;
  const restore = useEffectEvent(async () => {
    const { store } = page.view;
    const drafts = await page.code.loadDrafts();
    if (store)
      await drafts?.restoreWords({
        store,
        accountId,
        workspaceId,
        workspaces: state.status === 'ready' ? state.workspaces : [],
        show: showRecoveryNotice,
      });
  });
  useEffect(() => {
    if (isRead) void restore();
  }, [workspaceId, isRead]);

  function waitFor(line: WaitingLine): void {
    holdTask(line);
    waiting.current.push(line);
  }

  return {
    live,
    /** Loads the editors, and saves the lines that wait for them. */
    load: (): void => {
      void (waiting.current.length ? flush() : page.code.load());
    },
    /** Keeps the text of a person who can no longer write here. */
    leave: (text: string, description: string): boolean => {
      if (live.current?.view.role !== 'viewer') return false;
      strandText({ accountId, workspaceId }, text, description);
      return true;
    },
    add: (lines: readonly string[], description: string): void => {
      const { send, saved } = page.add;
      const instant = Date.now();
      lines
        .filter((line) => line.trim())
        .forEach((line, index) =>
          waitFor({
            accountId,
            workspaceId,
            line,
            description: index ? '' : description,
            ended: {
              instant,
              day: dayOfList(page, instant),
              saved: index ? undefined : saved,
            },
          }),
        );
      send({ type: 'added' });
      void flush();
    },
  };
}
