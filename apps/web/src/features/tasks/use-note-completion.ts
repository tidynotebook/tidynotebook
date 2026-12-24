import { useEffect, useLayoutEffect, useState } from 'react';
import { type Task } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import {
  createCompletionFeedback,
  taskKey,
  tasksDuringCompletion,
} from './completion-feedback.ts';
import { createTaskCommands } from './task-commands.ts';
import { rowMotion } from './task-list-rows.ts';
import { useTaskCompletion } from './use-task-completion.ts';
import type { useTasks } from './use-tasks.ts';

/** Completes and reopens the tasks beside a note, as the task lists do. */
export function useNoteCompletion(
  store: LocalStore,
  workspaceId: string,
  view: ReturnType<typeof useTasks>,
  fail: () => void,
) {
  const { account, role, unapplied } = view;
  const [, refresh] = useState(0);
  const [feedback] = useState(() =>
    createCompletionFeedback(
      () => refresh((value) => value + 1),
      () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    ),
  );
  useEffect(() => () => feedback.clear(), [feedback]);
  const known = new Map(view.tasks.map((task) => [taskKey(task), task]));
  useLayoutEffect(() => {
    feedback.observe(known, (task) => unapplied?.get(task.id));
  });
  const { complete } = useTaskCompletion({
    navigation: '',
    feedback,
    commands: createTaskCommands({
      deviceId: store.deviceId,
      roles: new Map(role ? [[workspaceId, role]] : []),
      zoneOf: view.zoneOf,
      enqueue: (target, command) =>
        store.tasks.enqueue(account?.accountId ?? '', target, command),
    }),
    selected: undefined,
    groups: [],
    addButton: () => null,
    fail,
    reopened: () => undefined,
  });
  /** The completion that a press on the check of a completed task removes. */
  const completionOf = (task: Task) =>
    task.state === 'completed'
      ? view.completions
          .filter((item) => item.taskId === task.id)
          .sort((a, b) => b.completedAt.localeCompare(a.completedAt))[0]
      : undefined;
  return {
    feedback,
    /** The tasks, with the ones that a completion just changed. */
    tasks: feedback.attempts.size
      ? tasksDuringCompletion(known, feedback.attempts)
      : view.tasks,
    completionOf,
    checking(task: Task) {
      const phase = rowMotion(feedback.attempts, task);
      return phase === 'checked' || phase === 'leaving';
    },
    async change(task: Task) {
      const completion = completionOf(task);
      const { notice } = feedback;
      const reopened = await complete(task, completion);
      if (reopened && notice && notice.completionId === completion?.id)
        feedback.dismiss(notice);
    },
  };
}

export type NoteCompletion = ReturnType<typeof useNoteCompletion>;
