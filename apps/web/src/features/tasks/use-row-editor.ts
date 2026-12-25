import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Task } from '@tidynotebook/core';
import { taskKey } from './completion-feedback.ts';
import type { EarlyCaret } from './early-editor.tsx';
import type { EditAnchor } from './edit-anchor.ts';
import type { useEditors } from './editors-load.ts';
import type { DraftDescription, KeptRowDraft } from './row-draft.ts';
import type { TaskRow } from './lists.ts';
import type { TaskGroups } from './task-list-rows.ts';
import {
  dropStrandedTasks,
  holdTask,
  settleTask,
  strandTask,
  strandedTasks,
  type TaskPlace,
  type TaskWords,
  type UnsavedTask,
} from './unsaved-tasks.ts';

type RowEdit = {
  readonly key: string;
  /** The task at the start of the edit. */
  readonly task: Task;
  readonly focusTitle: boolean;
  /** The words of the task, or the ones of an edit that no store has. */
  readonly words: Pick<Task, 'title' | 'description'>;
  /** Null until the code that keeps typed words is there. */
  readonly draft: KeptRowDraft | null;
  /** The row at the start, once the full editor has its place. */
  readonly anchor?: EditAnchor<TaskRow> | null;
  /** The caret of the small editor. */
  readonly caret?: EarlyCaret;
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
  { editors, drafts }: ReturnType<typeof useEditors>,
  place: TaskPlace,
) {
  const [edit, setEdit] = useState<RowEdit | null>(null);
  const description = useRef<DraftDescription | null>(null);
  const draftOf = (task: Task) =>
    drafts?.openRowDraft(task, description) ?? null;
  if (edit && !edit.draft && drafts)
    setEdit({ ...edit, draft: draftOf(edit.task) });
  const isFull = edit?.anchor !== undefined;
  /** Shows ended words in a message, unless the full editor saves them. */
  const leave = (last: RowEdit | null) => {
    if (!last?.done) return;
    if (isUnsaved(last)) {
      strandTask(last.done);
      last.draft?.end();
    } else settleTask(last.done);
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
      const lost = strandedTasks().filter(
        ({ isEdit, id }) => isEdit && id === task.id,
      );
      dropStrandedTasks(lost);
      const last = lost.at(-1);
      const words = last
        ? { title: last.line, description: last.description }
        : task;
      const draft = draftOf(task);
      draft?.join(words.title, words.description);
      setEdit({
        key,
        task,
        focusTitle,
        words,
        draft,
        ...(editors && {
          anchor: editors.editAnchor(groups, key, editRowKey),
        }),
      });
    },
    /** Puts the full editor in the place of the small one. */
    ready: (caret: EarlyCaret) => {
      if (edit && editors)
        setEdit({
          ...edit,
          caret,
          anchor: editors.editAnchor(groups, edit.key, editRowKey),
        });
    },
    /** Enter ended the edit before the full editor was there. */
    done: (words: TaskWords) => {
      if (!edit) return;
      if (edit.done) settleTask(edit.done);
      const done = { ...place, ...words, id: edit.task.id, isEdit: true };
      holdTask(done);
      setEdit({ ...edit, done });
    },
    close: (key: string) => {
      if (edit?.key === key) {
        leave(edit);
        edit.draft?.end();
      }
      setEdit((current) => (current?.key === key ? null : current));
    },
  };
}
