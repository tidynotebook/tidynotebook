import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Task } from '@tidynotebook/core';
import { typeInFocusedField } from '@tidynotebook/ui';
import { taskKey } from './completion-feedback.ts';
import { loadEditors, loadedEditors, type Editors } from './editors-load.ts';
import { holdTaskName, type HeldTaskName } from './held-task-name.ts';
import type { EditAnchor } from './edit-anchor.ts';
import type { DraftDescription, RowDraft } from './row-draft.ts';
import type { TaskRow } from './lists.ts';
import type { TaskGroups } from './task-list-rows.ts';

type RowEdit = {
  readonly key: string;
  readonly anchor: EditAnchor<TaskRow> | null;
  readonly editors: Editors;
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
  const held = useRef<HeldTaskName | null>(null);
  /** The text of a load that failed waits for the next edit of the row. */
  const kept = useRef({ key: '', text: '' });
  useEffect(() => () => void held.current?.end(), []);
  return {
    edit,
    drafts,
    /** The description in the open editor. */
    description,
    /** The groups with the edited row in the place where its edit started. */
    groups: edit
      ? edit.editors.keepEditedRow(groups, edit.anchor, editRowKey)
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
      const show = (editors: Editors) =>
        setEdit({
          key,
          anchor: editors.editAnchor(groups, key, editRowKey),
          editors,
          focusTitle,
        });
      held.current?.end();
      held.current = null;
      const editors = loadedEditors();
      if (editors) {
        show(editors);
        return;
      }
      // The editor code loads when an edit starts, so the list screen stays
      // small. The row has keys of its own, so it must not get the typed text.
      const name = holdTaskName(() => {
        name.end();
        held.current = null;
      });
      held.current = name;
      void loadEditors().then(async (answer) => {
        await name.settled();
        if (held.current !== name) return;
        held.current = null;
        const before = kept.current.key === key ? kept.current.text : '';
        const text = before + name.end().trimEnd();
        kept.current = { key, text: answer.ok ? '' : text };
        if (!answer.ok) {
          onLoadFailure();
          return;
        }
        flushSync(() => show(answer.value));
        typeInFocusedField(text);
      });
    },
    close: (key: string) =>
      setEdit((current) => (current?.key === key ? null : current)),
  };
}
