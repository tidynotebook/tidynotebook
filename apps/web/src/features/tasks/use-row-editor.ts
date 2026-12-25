import { useRef, useState } from 'react';
import type { Task } from '@tidynotebook/core';
import { taskKey } from './completion-feedback.ts';
import { editAnchor, keepEditedRow, type EditAnchor } from './edit-anchor.ts';
import type { DraftDescription, RowDraft } from './row-draft.ts';
import type { TaskRowEditor } from './task-list-editors.tsx';
import type { TaskRow } from './lists.ts';
import type { TaskGroups } from './task-list-rows.ts';

type RowEdit = {
  readonly key: string;
  readonly anchor: EditAnchor<TaskRow> | null;
  readonly Editor: typeof TaskRowEditor;
  readonly focusTitle: boolean;
};

/** The key of an open row in the edit anchor; a completion is never edited. */
const editRowKey = ({ task, completion }: TaskRow) =>
  completion ? '' : taskKey(task);

/** The one row of the list that shows its editor. */
export function useRowEditor(groups: TaskGroups, onLoadFailure: () => void) {
  const [edit, setEdit] = useState<RowEdit | null>(null);
  const drafts = useRef<{ key: string; draft: RowDraft } | null>(null);
  const description = useRef<DraftDescription | null>(null);
  return {
    edit,
    drafts,
    /** The description in the open editor. */
    description,
    /** The groups with the edited row in the place where its edit started. */
    groups: edit ? keepEditedRow(groups, edit.anchor, editRowKey) : groups,
    start: (task: Task, focusTitle = true) => {
      const key = taskKey(task);
      // An editor with unsaved changes stays open until the person saves or
      // cancels them.
      const open = document.getElementById('task-edit-title');
      if (
        open &&
        edit?.key !== key &&
        open.closest('[data-unsaved]') !== null
      ) {
        open.focus();
        return;
      }
      // The editor code loads when an edit starts, so the list screen stays small.
      import('./task-list-editors.tsx').then(
        ({ TaskRowEditor }) =>
          setEdit({
            key,
            anchor: editAnchor(groups, key, editRowKey),
            Editor: TaskRowEditor,
            focusTitle,
          }),
        onLoadFailure,
      );
    },
    close: (key: string) =>
      setEdit((current) => (current?.key === key ? null : current)),
  };
}
