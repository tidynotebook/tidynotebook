import { lazy, Suspense } from 'react';
import { useLocation } from 'react-router';
import { FrameSide, LoadingState, Notice, Page } from '@tidynotebook/ui';
import { isApplicationLaunch } from '../../lib/daily-note.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { taskKey } from './completion-feedback.ts';
import type { TaskRow } from './lists.ts';
import type { OlderCompletions } from './older-completions.tsx';
import { TaskGroups } from './task-groups.tsx';
import { TaskListEmpty } from './task-list-empty.tsx';
import { TaskListHeader } from './task-list-header.tsx';
import { TaskListRow } from './task-list-row.tsx';
import { TaskScheduling } from './task-scheduling.tsx';
import { rowMotion, taskRowKey } from './task-list-rows.ts';
import type { TaskListInput } from './use-task-list-data.ts';
import { useTaskList, type TaskListModel } from './use-task-list.ts';

// Most lists have nothing to state, so the notices load with the first one.
const TaskListNotices = lazy(async () => ({
  default: (await import('./task-list-notices.tsx')).TaskListNotices,
}));
const TaskAddLine = lazy(async () => ({
  default: (await import('./task-list-editors.tsx')).TaskAddLine,
}));
const TaskListDetails = lazy(async () => ({
  default: (await import('./task-list-details.tsx')).TaskListDetails,
}));
const FirstNoteInvitation = lazy(async () => ({
  default: (await import('../notes/first-note-invitation.tsx'))
    .FirstNoteInvitation,
}));

function ListNotices({ page }: { page: TaskListModel }) {
  const shown =
    page.change.notice ||
    page.failure ||
    page.linkMessage ||
    page.open.refused ||
    page.sort.failed ||
    page.scope.refusals.length > 0;
  return shown ? (
    <Suspense fallback={null}>
      <TaskListNotices page={page} />
    </Suspense>
  ) : null;
}

function EmptyList({ page }: { page: TaskListModel }) {
  const { workspaceId, accountId, view, list } = page;
  const location = useLocation();
  const empty = <TaskListEmpty list={list.id} />;
  if (
    list.id !== 'today' ||
    !isApplicationLaunch(location.state) ||
    view.role !== 'owner' ||
    !view.store ||
    !accountId
  )
    return empty;
  return (
    <Suspense fallback={empty}>
      <FirstNoteInvitation
        key={accountId + workspaceId}
        workspaceId={workspaceId}
        accountId={accountId}
        store={view.store}
        onDismiss={() => page.addButton.current?.focus()}
      >
        {empty}
      </FirstNoteInvitation>
    </Suspense>
  );
}

function ListItem({
  page,
  row,
  overdue,
  phase,
}: {
  page: TaskListModel;
  row: TaskRow;
  overdue: boolean;
  phase: ReturnType<typeof rowMotion>;
}) {
  const { task, completion } = row;
  const { view, scope, selected } = page;
  return (
    <TaskListRow
      task={task}
      completion={completion}
      actions={page.actions}
      list={page.list.id}
      accountId={page.accountId}
      assignee={page.directory
        .get(task.workspaceId)
        ?.find((member) => member.accountId === task.assigneeId)}
      selected={!!selected && taskKey(selected) === taskKey(task)}
      tabStop={page.tabStop === taskRowKey(row)}
      canComplete={
        scope.roles.get(task.workspaceId) !== 'viewer' &&
        (!completion || page.latest.get(task.id) === completion.id)
      }
      checking={phase === 'checked' || phase === 'leaving'}
      readOnly={page.commands.readOnly(task)}
      now={(completion ?? task).due ? page.now : 0}
      zone={view.zoneOf(task)}
      displayZone={view.zone}
      overdueGroup={overdue}
      workspace={scope.all ? scope.names.get(task.workspaceId) : undefined}
      reportLink={page.reportLink}
    />
  );
}

export function TaskListContent({
  Older,
  ...input
}: TaskListInput & { Older?: typeof OlderCompletions }) {
  const page = useTaskList(input);
  const { view, loading, completedList, rows, groups, commands, editor } = page;
  const { history } = input;
  useDocumentTitle(page.selected?.title ?? page.list.label);
  const adding = page.add.open && !page.readOnly && !!view.store;
  const empty = !adding && !loading && !view.failed && rows.length === 0;
  return (
    <Page
      emptyState={
        !empty ? null : history?.busy && !history.failed ? (
          <LoadingState shape="list" rows={3} label="Loading completions" />
        ) : (
          <EmptyList page={page} />
        )
      }
    >
      <TaskListHeader page={page} />
      {adding && (
        <Suspense
          fallback={
            <LoadingState shape="list" rows={2} label="Loading task editor" />
          }
        >
          <TaskAddLine page={page} />
        </Suspense>
      )}
      <ListNotices page={page} />
      {view.unreached && !completedList ? (
        <Notice message="The server did not answer. Your tasks show when it does." />
      ) : (
        loading && <LoadingState shape="list" rows={4} label="Loading tasks" />
      )}
      {groups.length > 0 && (
        <TaskGroups
          groups={groups}
          openGroups={page.openGroups}
          motionOf={({ task }) =>
            completedList ? undefined : rowMotion(page.attempts, task)
          }
          moveToToday={
            page.readOnly
              ? undefined
              : (items) =>
                  void page.changes.moveToToday(items.map(({ task }) => task))
          }
          editorOf={(row) =>
            !row.completion &&
            editor.edit?.key === taskKey(row.task) &&
            view.store &&
            !commands.readOnly(row.task) ? (
              <editor.edit.Editor page={page} row={row} />
            ) : null
          }
        >
          {(row, group, phase) => (
            <ListItem
              page={page}
              row={row}
              overdue={group === 'Overdue'}
              phase={phase}
            />
          )}
        </TaskGroups>
      )}
      {history && Older && (
        <Older history={history} rows={rows} loading={loading} empty={empty} />
      )}
      <TaskScheduling page={page} />
      <FrameSide>
        <Suspense fallback={null}>
          <TaskListDetails page={page} />
        </Suspense>
      </FrameSide>
    </Page>
  );
}
