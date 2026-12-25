import { useEffect, type RefObject } from 'react';
import type { Priority, Task } from '@tidynotebook/core';
import type { TaskRepeat } from '@tidynotebook/api-client';
import type { StepChange } from '../../lib/task-steps.ts';
import type { LineRanges } from './use-line-ranges.ts';

/** The unsaved state of a task editor. */
export type RowDraft = {
  /** The task at the start of the edit, or nothing for a new task. */
  original?: Task | undefined;
  workspaceId: string;
  line: string;
  description: string;
  date: string | null;
  time: string | null;
  assignee: string | null;
  priority: Priority | null;
  ranges: LineRanges;
  repeat: TaskRepeat | null | undefined;
};

/** The draft of a task that the person did not change. */
export const untouchedDraft = (
  task: Pick<Task, 'workspaceId'> & Partial<Task>,
  original?: Task,
): RowDraft => ({
  original,
  workspaceId: task.workspaceId,
  line: task.title ?? '',
  description: task.description ?? '',
  date: null,
  time: null,
  assignee: null,
  priority: null,
  ranges: { assigneeChoices: [], plain: [] },
  repeat: undefined,
});

type ChangeSteps = (description: string) => StepChange;

/**
 * The description in the open editor of a row. The side panel changes the
 * steps of the same task, and the save of the editor must keep that change.
 */
export type DraftDescription = {
  key: string;
  /** False when the draft has other steps, so it would lose the change. */
  takes: (change: ChangeSteps) => boolean;
  /** Answers what the person must know about the steps of the draft. */
  apply: (change: ChangeSteps) => string | undefined;
};

/** Where the draft of an editor stays outside it. */
export type KeptRowDraft = {
  read: () => RowDraft | undefined;
  write: (draft: RowDraft) => void;
  description: RefObject<DraftDescription | null>;
};

/** The description of a draft, which takes the changes of the side panel. */
export function draftDescription(
  { original, description }: { original: Task; description: string },
  change: (original: Task, description: string) => void,
): DraftDescription {
  const refuses = (changed: StepChange) =>
    description !== original.description &&
    !!changed.message &&
    changed.description === description;
  return {
    key: original.workspaceId + original.id,
    takes: (steps) => !refuses(steps(description)),
    apply(steps) {
      const changed = steps(description);
      // The person changed the draft during the save. With its old base, a
      // save of the editor finds the conflict.
      if (!refuses(changed))
        change(
          {
            ...original,
            description: steps(original.description).description,
          },
          changed.description,
        );
      return changed.message;
    },
  };
}

/** Keeps the newest draft outside the editor, and lets the side panel change its steps. */
export function useRowDraft(
  kept: KeptRowDraft | undefined,
  draft: RowDraft | undefined,
  change: (original: Task, description: string) => void,
) {
  useEffect(() => {
    if (draft) kept?.write(draft);
  });
  useEffect(() => {
    if (!kept || !draft) return;
    const target = kept.description;
    const { original, description } = draft;
    if (!original) return;
    target.current = draftDescription({ original, description }, change);
    return () => {
      target.current = null;
    };
  });
}
