import { useLayoutEffect, useRef, useState } from 'react';
import type { UpdateTaskInput } from '@tidynotebook/api-client';
import type { Task } from '@tidynotebook/core';
import { taskKey } from './completion-feedback.ts';
import { editorsKey, useEditors } from './editors-load.ts';
import { taskDestination } from './lists.ts';
import { createTaskCommands } from './task-commands.ts';
import { latestCompletions, tabStopRow } from './task-list-rows.ts';
import { useAddTask } from './use-add-task.ts';
import { useRowActions } from './use-row-actions.ts';
import { useRowEditor } from './use-row-editor.ts';
import { useTaskChanges } from './use-task-changes.ts';
import { useTaskCompletion } from './use-task-completion.ts';
import { useTaskDrag } from './use-task-drag.ts';
import { useTaskListData, type TaskListInput } from './use-task-list-data.ts';
import { useTaskPicks } from './use-task-picks.ts';
import { useTaskSelection } from './use-task-selection.ts';

export type TaskListModel = ReturnType<typeof useTaskList>;

/**
 * An editor or an undo runs after the list drew again, so it needs the copy
 * of a task that the last save wrote.
 */
function useNewest(tasks: ReadonlyMap<string, Task>) {
  const newest = useRef(tasks);
  useLayoutEffect(() => {
    newest.current = tasks;
  });
  return newest;
}

/** Why the list or a change of it failed, as the page states it. */
function useFailure(unread: boolean) {
  const [{ message, key, code }, setFailure] = useState({
    message: '',
    key: '',
    /** Why the editors did not load. Another failure does not hide it. */
    code: '',
  });
  return {
    failure: [
      code,
      message ||
        (unread ? 'The tasks could not be read from this device.' : ''),
    ]
      .filter(Boolean)
      .join(' '),
    /** The failure of one task, or of the editors, by its key. */
    failureOf: (task: string) =>
      task === editorsKey ? code : task === key ? message : '',
    fail: (
      text = 'The task change could not be saved on this device.',
      task = '',
    ) =>
      setFailure((now) =>
        task === editorsKey
          ? { ...now, code: text }
          : { ...now, message: text, key: task },
      ),
    /** Removes the failure of a task after its next change. */
    settle: (task: string) =>
      setFailure((now) =>
        task === editorsKey
          ? now.code
            ? { ...now, code: '' }
            : now
          : now.key === task
            ? { ...now, message: '', key: '' }
            : now,
      ),
  };
}

/** The state of one task list page, which its views share. */
export function useTaskList(input: TaskListInput) {
  const { workspaceId, list, feedback, change, view } = input;
  const data = useTaskListData(input);
  const { accountId, scope, known, groups, rows } = data;
  const { selected } = data.open;
  const completedList = list.id === 'completed';
  const readOnly = !view.role || view.role === 'viewer';
  const { failure, failureOf, fail, settle } = useFailure(view.failed);
  const [linkMessage, reportLink] = useState('');
  const addButton = useRef<HTMLButtonElement>(null);
  const add = useAddTask(!completedList, addButton);

  const { store } = view;
  const commands = createTaskCommands({
    deviceId: store?.deviceId ?? '',
    roles: scope.roles,
    enqueue:
      store && ((...queued) => store.tasks.enqueue(accountId, ...queued)),
  });
  const viewedWorkspace = scope.all ? null : workspaceId;
  const destinationOf = (task: Task) =>
    taskDestination(
      task,
      list.id,
      viewedWorkspace,
      accountId,
      Date.now(),
      view.zoneOf,
    );
  const selection = useTaskSelection(
    workspaceId,
    list.id,
    data.requested,
    view.lastRead,
  );
  const completion = useTaskCompletion({
    navigation: data.navigation,
    feedback,
    commands,
    selected,
    groups,
    addButton: () => addButton.current,
    fail,
    reopened(task) {
      const destination = destinationOf(task);
      if (destination) void changes.reopened(task, destination.label);
    },
  });
  const code = useEditors(fail, settle);
  const editor = useRowEditor(
    groups,
    code,
    { accountId, workspaceId },
    (task) => !commands.readOnly(task),
  );
  const [focusedRow, setFocusedRow] = useState<string | null>(null);
  const newestTasks = useNewest(known.tasks);
  const changes = useTaskChanges({
    commands,
    store,
    accountId,
    roles: scope.roles,
    lastRead: view.lastRead,
    zoneOf: view.zoneOf,
    leaves: (task) => destinationOf(task) !== undefined,
    addButton: () => addButton.current,
    show: change.show,
    showRunning: change.showRunning,
    fail,
  });
  const picks = useTaskPicks(editor.groups, commands.readOnly);
  const drag = useTaskDrag((tasks, date) =>
    changes.reschedule(picks.still(tasks), date),
  );
  const actions = useRowActions({
    commands,
    picks,
    drag,
    selection,
    selected,
    complete(...completed) {
      change.dismiss();
      return completion.complete(...completed);
    },
    startEdit: editor.start,
    focused: setFocusedRow,
    changes,
    fail,
  });

  return {
    ...data,
    workspaceId,
    list,
    completedList,
    view,
    readOnly,
    change,
    changes,
    failure,
    failureOf,
    fail,
    settle,
    linkMessage,
    reportLink,
    addButton,
    add,
    newestTasks,
    selected,
    groups: editor.groups,
    latest: latestCompletions(rows),
    tabStop: tabStopRow(
      editor.groups,
      focusedRow,
      selected ? taskKey(selected) : null,
    ),
    attempts: feedback.attempts,
    loading: completedList ? view.reading : view.loading,
    commands,
    selection,
    picks,
    drag,
    completionContext: completion.context,
    editor,
    actions,
    destinationOf,
    code,
    /** Edits a task. Answers false after a failure, which the page states. */
    async update(
      task: Task,
      command: UpdateTaskInput['command'],
      link?: Parameters<typeof commands.update>[2],
    ) {
      try {
        await commands.update(task, command, link);
        return true;
      } catch {
        fail();
        return false;
      }
    },
  };
}
