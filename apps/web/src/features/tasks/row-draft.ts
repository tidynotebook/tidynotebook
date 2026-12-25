import { useEffect, type RefObject } from 'react';
import type { Priority, Task } from '@tidynotebook/core';
import type { TaskRepeat } from '@tidynotebook/api-client';
import type { StepChange } from '../../lib/task-steps.ts';
import type { LineRanges } from './use-line-ranges.ts';

/** The unsaved state of a row editor. */
export type RowDraft = {
  original: Task;
  line: string;
  description: string;
  date: string | null;
  time: string | null;
  assignee: string | null;
  priority: Priority | null;
  ranges: LineRanges;
  repeat: TaskRepeat | null | undefined;
};

type ChangeSteps = (description: string) => StepChange | null;

/**
 * The description in the open editor of a row. The side panel changes the
 * steps of the same task, and the save of the editor must keep that change.
 */
export type DraftDescription = {
  key: string;
  takes: (change: ChangeSteps) => boolean;
  apply: (change: ChangeSteps) => void;
};

/** Where the draft of an editor stays outside it. */
export type KeptRowDraft = {
  read: () => RowDraft | undefined;
  write: (draft: RowDraft) => void;
  description: RefObject<DraftDescription | null>;
};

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
    const { original, description } = draft;
    const target = kept.description;
    target.current = {
      key: original.workspaceId + original.id,
      takes: (steps) =>
        description === original.description || steps(description) !== null,
      apply(steps) {
        const changed = (text: string) => steps(text)?.description ?? text;
        change(
          { ...original, description: changed(original.description) },
          changed(description),
        );
      },
    };
    return () => {
      target.current = null;
    };
  });
}
