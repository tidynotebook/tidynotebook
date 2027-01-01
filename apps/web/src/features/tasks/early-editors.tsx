/** The editors of the list. A small one shows until the full one is there. */
import { useContext, useEffect, useEffectEvent, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Task } from '@tidynotebook/core';
import { FrameSideTarget, Stack } from '@tidynotebook/ui';
import { taskRowElement } from '../../lib/task-completion-selection.ts';
import { taskKey } from './completion-feedback.ts';
import { editorsKey } from './editors-load.ts';
import { EarlyEditor } from './early-editor.tsx';
import { rowWorkspace, selfOf } from './editor-base.ts';
import type { KeptRowDraft } from './row-draft.ts';
import type { StillOptions } from './still-controls.tsx';
import { dayOfList, useEarlyLines } from './use-early-lines.ts';
import type { TaskListModel } from './use-task-list.ts';

/** The draft of the line, once its code is there. Each new task has its own one. */
function useNewDraft({ add, scope, workspaceId, code }: TaskListModel) {
  const { added, date, target } = add;
  const { drafts } = code;
  const workspaceIds = [
    workspaceId,
    ...[...(scope.all ? scope.roles : [])].flatMap(([id, role]) =>
      role === 'viewer' || id === workspaceId ? [] : [id],
    ),
  ];
  const open = (isFirst: boolean) => ({
    added,
    date,
    drafts,
    draft:
      drafts?.openNewTask({
        // A lost workspace stays chosen, and the form then asks for another one.
        // Other people can read the workspace of the page.
        workspaceId: scope.all && target ? target : workspaceId,
        workspaceIds,
        offered: add.words,
        day: date,
        isFirst,
      }) ?? null,
  });
  const [now, setNow] = useState(() => open(true));
  if (now.added !== added || now.date !== date || now.drafts !== drafts)
    setNow(open(now.added === added));
  return now.draft;
}

/** The options that the full editor starts with, except the ones in the words. */
function stillOptions(
  page: TaskListModel,
  draft: KeptRowDraft | null,
  task?: Task,
): StillOptions {
  const { accountId, directory, now, scope, view } = page;
  const kept = draft?.read();
  const start = task
    ? { ...task, ...task.due }
    : {
        workspaceId: page.workspaceId,
        assigneeId: accountId,
        priority: 4 as const,
        date: dayOfList(page, now),
        time: undefined,
      };
  const workspaceId = kept?.workspaceId ?? start.workspaceId;
  const members = directory.get(workspaceId);
  const date = kept?.date ?? start.date;
  const time = kept?.time ?? start.time;
  return {
    accountId,
    assignee: kept?.assignee ?? start.assigneeId,
    members: members?.length ? members : [selfOf(page)],
    due: date ? { date, ...(time && { time }) } : null,
    now,
    zone: task ? view.zoneOf(task) : view.zone,
    displayZone: view.zone,
    priority: kept?.priority ?? start.priority,
    workspaceName:
      !task && scope.all
        ? (scope.names.get(workspaceId) ?? 'Workspace')
        : undefined,
  };
}

function OpenAddLine({
  page,
  lines,
}: {
  page: TaskListModel;
  lines: ReturnType<typeof useEarlyLines>;
}) {
  const { add, code, readOnly, view, accountId, workspaceId } = page;
  const draft = useNewDraft(page);
  const close = (restoreFocus: boolean) => {
    draft?.end();
    add.close(restoreFocus);
  };
  // A person who can no longer write here gets the words in a message.
  const leave = useEffectEvent(() => {
    const words = draft?.read();
    if (words && lines.leave(words.line, words.description)) draft?.end();
  });
  useEffect(() => () => leave(), []);
  return add.caret && code.editors && draft ? (
    <code.editors.TaskAddLine
      page={page}
      live={lines.live}
      draft={draft}
      close={close}
    />
  ) : (
    <Stack gap={{ fine: 2, coarse: 1 }}>
      <EarlyEditor
        options={stillOptions(page, draft)}
        place={{ accountId, workspaceId }}
        words={add.words}
        draft={draft}
        focus
        load={lines.load}
        isReady={code.editors !== null && !readOnly && !!view.store}
        ready={(caret) => add.send({ type: 'ready', caret })}
        enter={(ended, description) => {
          lines.add(ended, description);
          draft?.end();
        }}
        leave={(text, description) => {
          if (!draft) lines.leave(text, description);
        }}
        close={close}
      />
      {/* The full editor has its notice here. */}
      <div />
    </Stack>
  );
}

/** The line that adds tasks. */
export function AddLine({ page }: { page: TaskListModel }) {
  const lines = useEarlyLines(page);
  // The role and the store of the page can still load.
  return page.add.open && page.view.role !== 'viewer' ? (
    <OpenAddLine page={page} lines={lines} />
  ) : null;
}

/** The editor in the place of its row, while the code of the full one loads. */
export function EarlyRowEditor({
  page,
  overdueGroup,
}: {
  page: TaskListModel;
  overdueGroup: boolean;
}) {
  const { code, editor } = page;
  const side = useContext(FrameSideTarget);
  if (!editor.edit) return null;
  const { task, focusTitle, lost, draft, done } = editor.edit;
  return (
    <EarlyEditor
      key={taskKey(task)}
      task={task}
      options={{ ...stillOptions(page, draft, task), overdueGroup }}
      row={{
        moreDetails: !side.visible || side.overlay,
        workspace: rowWorkspace(page, task),
      }}
      place={{ accountId: page.accountId, workspaceId: task.workspaceId }}
      words={lost ? { title: lost.line, description: lost.description } : task}
      draft={draft}
      focus={focusTitle}
      load={() => void code.load()}
      isReady={code.editors !== null}
      ready={editor.ready}
      enter={([line = ''], description) => {
        editor.done({ line, description });
        void code.load();
      }}
      change={(line, description) => {
        if (done && line.trim()) editor.done({ line, description });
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
