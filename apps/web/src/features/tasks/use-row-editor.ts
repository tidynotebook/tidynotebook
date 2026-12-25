import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Task } from '@tidynotebook/core';
import { taskKey } from './completion-feedback.ts';
import type { EarlyText } from './early-editor.tsx';
import type { EditAnchor } from './edit-anchor.ts';
import type { useEditors } from './editors-load.ts';
import type { DraftDescription, RowDraft } from './row-draft.ts';
import type { TaskRow } from './lists.ts';
import type { TaskGroups } from './task-list-rows.ts';
import {
  holdTask,
  settleTask,
  strandTask,
  type TaskPlace,
  type TaskWords,
  type UnsavedTask,
} from './unsaved-tasks.ts';

type RowEdit = {
  readonly key: string;
  /** The task at the start of the edit. */
  readonly task: Task;
  readonly focusTitle: boolean;
  /** The row at the start, once the full editor has its place. */
  readonly anchor?: EditAnchor<TaskRow> | null;
  /** The text of the small editor, which the full one starts with. */
  readonly early?: EarlyText;
  /** The words that the person ended with Enter in the small editor. */
  readonly done?: UnsavedTask;
};

/** The key of an open row in the edit anchor; a completion is never edited. */
const editRowKey = ({ task, completion }: TaskRow) =>
  completion ? '' : taskKey(task);

/** The full editor saves the words as soon as it has its place. */
const isUnsaved = ({ anchor }: RowEdit) => anchor === undefined;

/** The one row of the list that shows its editor. */
export function useRowEditor(
  groups: TaskGroups,
  { editors }: ReturnType<typeof useEditors>,
  place: TaskPlace,
) {
  const [edit, setEdit] = useState<RowEdit | null>(null);
  const drafts = useRef<{ key: string; draft: RowDraft } | null>(null);
  const description = useRef<DraftDescription | null>(null);
  const isFull = edit?.anchor !== undefined;
  /** Shows ended words in a message, unless the full editor saves them. */
  const leave = (last: RowEdit | null) => {
    if (last?.done) (isUnsaved(last) ? strandTask : settleTask)(last.done);
  };
  const latest = useRef(edit);
  useLayoutEffect(() => {
    latest.current = edit;
  });
  useEffect(() => () => leave(latest.current), []);
  return {
    edit,
    /** The code of the full editor, once it has the place of the small one. */
    editors: isFull ? editors : null,
    drafts,
    /** The description in the open editor. */
    description,
    /** The groups with the edited row in the place where its edit started. */
    groups:
      edit?.anchor !== undefined && editors
        ? editors.keepEditedRow(groups, edit.anchor, editRowKey)
        : groups,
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
      setEdit({
        key,
        task,
        focusTitle,
        ...(editors && {
          anchor: editors.editAnchor(groups, key, editRowKey),
        }),
      });
    },
    /** Gives the text of the small editor to the full one. */
    ready: (early: EarlyText) => {
      if (!edit || !editors) return;
      const { key, task } = edit;
      const { text: line, description } = early;
      if (line !== task.title || description !== task.description)
        drafts.current = {
          key,
          draft: { ...editors.untouchedDraft(task, task), line, description },
        };
      setEdit({
        ...edit,
        early,
        anchor: editors.editAnchor(groups, key, editRowKey),
      });
    },
    done: (words: TaskWords) => {
      if (!edit) return;
      if (edit.done) settleTask(edit.done);
      const done = { ...place, ...words, isEdit: true };
      holdTask(done);
      setEdit({ ...edit, done });
    },
    close: (key: string) => {
      if (edit?.key === key) leave(edit);
      setEdit((current) => (current?.key === key ? null : current));
    },
  };
}
