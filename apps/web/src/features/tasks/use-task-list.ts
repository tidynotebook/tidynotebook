import { useLayoutEffect, useRef, useState } from 'react';
import type {
  CreateTaskInput,
  UpdateTaskInput,
} from '@tidynotebook/api-client';
import type { Task } from '@tidynotebook/core';
import { taskKey } from './completion-feedback.ts';
import { taskDestination } from './lists.ts';
import { createTaskCommands } from './task-commands.ts';
import { latestCompletions, tabStopRow } from './task-list-rows.ts';
import { useAddTask } from './use-add-task.ts';
import { useChangeNotice } from './use-change-notice.ts';
import { useRowActions } from './use-row-actions.ts';
import { useRowEditor } from './use-row-editor.ts';
import { useTaskChanges } from './use-task-changes.ts';
import { useTaskCompletion } from './use-task-completion.ts';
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
  const [failure, setFailure] = useState('');
  return {
    failure:
      failure ||
      (unread ? 'The tasks could not be read from this device.' : ''),
    fail: (message = 'The task change could not be saved on this device.') =>
      setFailure(message),
  };
}

/** The state of one task list page, which its views share. */
export function useTaskList(input: TaskListInput) {
  const { workspaceId, list, feedback, view } = input;
  const data = useTaskListData(input);
  const { accountId, scope, known, groups, rows } = data;
  const { selected } = data.open;
  const completedList = list.id === 'completed';
  const readOnly = !view.role || view.role === 'viewer';
  // The page shows one toast at a time.
  const change = useChangeNotice(() => {
    if (feedback.notice) feedback.dismiss(feedback.notice);
  });
  const { failure, fail } = useFailure(view.failed);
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
    data.requestedTask,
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
      if (destination) change.show(`Reopened in ${destination.label}.`);
    },
  });
  const editor = useRowEditor(groups, () =>
    fail('The task editor could not load. Check the connection and try again.'),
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
    fail,
  });
  const picks = useTaskPicks(editor.groups, commands.readOnly);
  const actions = useRowActions({
    commands,
    picks,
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
    completionContext: completion.context,
    editor,
    actions,
    destinationOf,
    create: async (target: string, body: CreateTaskInput) => {
      const { newTaskDestination } = await import('./input.ts');
      const role = await commands.create(target, body);
      // The new task is selected, so a docked panel shows it at once.
      await selection.showCreated(target, body.id);
      add.send({
        type: 'saved',
        addedTo: newTaskDestination(
          body,
          accountId,
          target,
          role,
          list.id,
          viewedWorkspace,
          view.zone,
          view.zoneOf,
        ),
      });
    },
    /** Edits a task. Answers false after a failure, which the page states. */
    async update(
      task: Task,
      command: UpdateTaskInput['command'],
      revision?: number,
    ) {
      try {
        await commands.update(task, command, revision);
        return true;
      } catch {
        fail();
        return false;
      }
    },
  };
}
