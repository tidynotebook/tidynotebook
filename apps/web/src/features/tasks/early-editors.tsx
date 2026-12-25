/** The editors of the list. A small one shows until the full one is there. */
import { flushSync } from 'react-dom';
import { Stack } from '@tidynotebook/ui';
import { taskRowElement } from '../../lib/task-completion-selection.ts';
import { taskKey } from './completion-feedback.ts';
import { editorsKey } from './editors-load.ts';
import { EarlyEditor } from './early-editor.tsx';
import { useEarlyLines } from './use-early-lines.ts';
import type { TaskListModel } from './use-task-list.ts';

/** The line that adds tasks. */
export function AddLine({ page }: { page: TaskListModel }) {
  const { add, code, readOnly, view, accountId, workspaceId } = page;
  const { live, load, add: addLines, leave } = useEarlyLines(page);
  // The role and the store of the page can still load.
  if (!add.open || view.role === 'viewer') return null;
  return add.early && code.editors ? (
    <code.editors.TaskAddLine page={page} live={live} />
  ) : (
    <Stack gap={{ fine: 2, coarse: 1 }}>
      <EarlyEditor
        place={{ accountId, workspaceId }}
        words={add.words}
        focus
        load={load}
        isReady={code.editors !== null && !readOnly && !!view.store}
        ready={(early) => add.send({ type: 'ready', early })}
        enter={addLines}
        leave={leave}
        close={add.close}
      />
      {/* The full editor has its notice here. */}
      <div />
    </Stack>
  );
}

export function EarlyRowEditor({ page }: { page: TaskListModel }) {
  const { code, editor } = page;
  if (!editor.edit) return null;
  const { task, focusTitle, done } = editor.edit;
  return (
    <EarlyEditor
      key={taskKey(task)}
      task={task}
      place={{ accountId: page.accountId, workspaceId: task.workspaceId }}
      words={task}
      focus={focusTitle}
      load={() => void code.load()}
      isReady={code.editors !== null}
      ready={editor.ready}
      enter={([line = ''], description) => {
        editor.done({ line, description });
        void code.load();
      }}
      close={() => {
        // The save after Enter waits for the full editor, which then closes.
        if (done && !page.failureOf(editorsKey)) return;
        page.settle(editorsKey);
        // The row must be back in the list before it can take the focus.
        flushSync(() => editor.close(taskKey(task)));
        taskRowElement(task)?.focus();
      }}
    />
  );
}
