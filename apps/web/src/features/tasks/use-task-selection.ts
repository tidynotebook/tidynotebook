import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { Task } from '@tidynotebook/core';
import type { TaskListId } from './lists.ts';
import { taskPath } from './task-path.ts';

/**
 * The selected task, which the address holds. The history entry states whether
 * the list opened the details, so a close goes back to the entry of the list.
 */
export function useTaskSelection(
  workspaceId: string,
  list: TaskListId,
  requestedTask: string | null | undefined,
  /** Settles when the list has the newest write of this device. */
  lastRead: { readonly current: Promise<void> | undefined },
) {
  const navigate = useNavigate();
  const location = useLocation();
  const navigation = location.key;
  const openedHere = location.state?.taskDetailsOpenedHere === true;
  /** The control that gets the focus when the details close. */
  const opener = useRef<HTMLElement | null>(null);

  // A selection, also from a link, brings its row into view. It opens no
  // editor and leaves a collapsed panel collapsed.
  useEffect(() => {
    if (!requestedTask) return;
    document
      .querySelector(
        `[data-task-row="${CSS.escape(workspaceId + requestedTask)}"]`,
      )
      ?.scrollIntoView({ block: 'nearest' });
  }, [requestedTask, workspaceId, navigation]);

  /**
   * Shows a task. A task that replaces another one adds no history entry, so
   * the entry before it is the list only when it was that for the first task.
   */
  function show(target: string, taskId: string) {
    void navigate(taskPath(target, list, taskId), {
      replace: !!requestedTask,
      state: { taskDetailsOpenedHere: !requestedTask || openedHere },
    });
  }

  return {
    opener,
    /**
     * Shows a task that this device just created. The list must hold it
     * first, because the server cannot answer for a task that still waits.
     */
    async showCreated(target: string, taskId: string) {
      await lastRead.current;
      show(target, taskId);
    },
    select(task: Task, row: HTMLElement) {
      opener.current = row;
      if (requestedTask !== task.id || workspaceId !== task.workspaceId)
        show(task.workspaceId, task.id);
    },
    close: () => {
      if (openedHere) void navigate(-1);
      else
        void navigate('/w/' + workspaceId + '/tasks/' + list, {
          replace: true,
        });
      opener.current?.focus();
    },
  };
}
