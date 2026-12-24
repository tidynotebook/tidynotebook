import { useMemo } from 'react';
import {
  generateUUID,
  reopenTask,
  type Task,
  type TaskCompletion,
} from '@tidynotebook/core';
import type { TaskCompletionContext } from '../../lib/task-completion-selection.ts';
import { taskKey, type CompletionFeedback } from './completion-feedback.ts';
import { focusOrHeading, pageHeading, rowFocusTarget } from './row-focus.ts';
import type { TaskCommands } from './task-commands.ts';
import type { TaskGroups } from './task-list-rows.ts';

/**
 * Moves the focus from a check that the person pressed to a row that stays.
 * It leaves the focus alone when the person moved it in the meantime.
 */
function focusKeeper(
  trigger: HTMLElement | undefined,
  addButton: () => HTMLElement | null,
) {
  if (!trigger || trigger !== document.activeElement) return null;
  const heading = pageHeading(trigger);
  return {
    next: () => rowFocusTarget(trigger, 1, 'row') ?? addButton(),
    move(next: HTMLElement | null) {
      if (
        document.activeElement === trigger ||
        (!trigger.isConnected && document.activeElement === document.body)
      )
        focusOrHeading(next, heading);
    },
  };
}

/** Completes a task from its row, and opens a completed task again. */
export function useTaskCompletion({
  navigation,
  feedback,
  commands,
  selected,
  groups,
  addButton,
  fail,
  reopened,
}: {
  navigation: string;
  feedback: CompletionFeedback;
  commands: TaskCommands;
  selected: Task | undefined;
  groups: TaskGroups;
  addButton: () => HTMLElement | null;
  fail: () => void;
  /** States a task that the person opened again. */
  reopened: (task: Task) => void;
}) {
  const context = useMemo<TaskCompletionContext>(
    () => ({ navigation, intent: null }),
    [navigation],
  );

  async function reopen(
    task: Task,
    completion: TaskCompletion,
    trigger: HTMLElement | undefined,
  ) {
    const focus = focusKeeper(trigger, addButton);
    const next = focus?.next() ?? null;
    let role;
    try {
      role = await commands.reopen(task, completion.id);
    } catch {
      fail();
      return false;
    }
    const result = reopenTask(task, completion, completion.id, role);
    if (result.kind === 'reopened') reopened(result.task);
    focus?.move(next);
    return true;
  }

  async function complete(
    task: Task,
    completion?: TaskCompletion,
    trigger?: HTMLElement,
  ) {
    if (completion) return reopen(task, completion, trigger);
    const attempt = feedback.attempts.get(taskKey(task));
    if (attempt?.phase === 'checked' || attempt?.phase === 'leaving')
      return feedback.undo(attempt, generateUUID());
    const focus = focusKeeper(trigger, addButton);
    const completionId = generateUUID();
    const { mutationId } = commands.ids();
    const clearIntent = () => {
      if (context.intent?.completionIds.includes(completionId))
        context.intent = null;
    };
    return feedback.start({
      task,
      completionId,
      mutationId,
      async save() {
        if (selected && taskKey(selected) === taskKey(task))
          context.intent = {
            task,
            before: groups.flatMap(([, rows]) => rows.map(({ task }) => task)),
            completionIds: [
              ...(context.intent?.completionIds ?? []),
              completionId,
            ],
          };
        try {
          await commands.complete(task, completionId, mutationId);
          return true;
        } catch {
          clearIntent();
          fail();
          return false;
        }
      },
      async reopen(undoId) {
        try {
          await commands.reopen(task, completionId, { mutationId: undoId });
          clearIntent();
          return true;
        } catch {
          // The completion toast states the failure while it is on the page.
          if (feedback.notice?.completionId !== completionId) fail();
          return false;
        }
      },
      onExit() {
        focus?.move(focus.next());
      },
    });
  }

  return { context, complete };
}
