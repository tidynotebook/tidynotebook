import { lazy, Suspense, useContext, useEffect, useRef, useState } from 'react';
import { createSearchParams, useParams, useSearchParams } from 'react-router';
import type { UpdateTaskInput } from '@notesapp/api-client';
import { useTaskDirectory } from './members.tsx';
import {
  floatingTimeAt,
  generateUUID,
  taskDueState,
  type Task,
  type TaskCompletion,
} from '@notesapp/core';
import type { QueuedTaskCommand } from '@notesapp/sync';
import {
  Button,
  Dialog,
  DialogBody,
  EmptyState,
  FrameSide,
  FrameSideTarget,
  Inline,
  LoadingState,
  Menu,
  MoreIcon,
  Notice,
  Page,
  PageHeader,
  PlusIcon,
  SectionHeading,
  Stack,
  TaskListIcon,
  rowClassName,
} from '@notesapp/ui';
import { useNow } from '../../shell/now.ts';
import { initialOf } from '../../lib/initial.ts';
import { TaskCheck, TaskFacts, dayLabel } from './task-facts.tsx';
import { useTaskScope } from './scope.ts';
import { useTasks } from './use-tasks.ts';
import { rowsForList, taskLists, type TaskRow } from './lists.ts';
import { orderNeighbours, reorderTasks, sameOrderGroup } from './order.ts';
import { useOlderCompletions } from './completed.ts';
const TaskEditor = lazy(async () => ({
  default: (await import('./editor.tsx')).TaskEditor,
}));
const TaskDetails = lazy(async () => ({
  default: (await import('./details.tsx')).TaskDetails,
}));

export function TasksView() {
  const params = useParams(),
    workspaceId = params.workspaceId ?? '',
    list = taskLists.find((list) => list.id === params.list) ?? taskLists[1];
  return (
    <TaskListPage
      key={workspaceId + list.id}
      workspaceId={workspaceId}
      list={list}
    />
  );
}
function TaskListPage({
  workspaceId,
  list,
}: {
  workspaceId: string;
  list: (typeof taskLists)[number];
}) {
  const view = useTasks(workspaceId),
    now = useNow(),
    side = useContext(FrameSideTarget),
    [query, setQuery] = useSearchParams();
  const [adding, setAdding] = useState(() => query.has('add')),
    [chosen, setChosen] = useState<{ workspaceId: string; id: string } | null>(
      null,
    ),
    [failure, setFailure] = useState('');
  const scope = useTaskScope(workspaceId, list.id, view);
  const accountId = view.account?.accountId ?? '';
  const directory = useTaskDirectory();
  const people =
    directory.get(workspaceId) ??
    (view.account
      ? [{ accountId, name: view.account.name || 'You', timeZone: view.zone }]
      : []);
  const requestedTask = query.get('task'),
    requestedAdd = query.has('add');
  const detailOpener = useRef<HTMLElement | null>(null);
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (requestedAdd) setAdding(true);
    if (!requestedTask) {
      opened.current = null;
      return;
    }
    if (
      opened.current === requestedTask ||
      !view.tasks.some((t) => t.id === requestedTask)
    )
      return;
    opened.current = requestedTask;
    setChosen({ workspaceId, id: requestedTask });
    const opener = document.activeElement;
    if (opener instanceof HTMLElement && !side.drawer) side.open?.(opener);
  }, [requestedTask, requestedAdd, side, view.tasks, workspaceId]);
  const history = useOlderCompletions(
    list.id === 'completed' ? view.store : null,
    accountId,
    workspaceId,
    view.completions,
  );
  const knownTasks = new Map(
    scope.tasks.map((task) => [task.workspaceId + task.id, task]),
  );
  const knownCompletions = new Map(
    view.completions.map((item) => [item.id, item]),
  );
  if (list.id === 'completed') {
    for (const { task, completion } of history.items) {
      if (!knownTasks.has(task.workspaceId + task.id))
        knownTasks.set(task.workspaceId + task.id, task);
      const current = knownTasks.get(task.workspaceId + task.id);
      if (
        !knownCompletions.has(completion.id) &&
        !(
          current?.state === 'open' &&
          current.occurrenceId === completion.occurrenceId
        )
      )
        knownCompletions.set(completion.id, completion);
    }
  }
  const readOnly = !view.role || view.role === 'viewer',
    chosenTask = chosen
      ? knownTasks.get(chosen.workspaceId + chosen.id)
      : undefined,
    selected = chosenTask?.trashedAt ? undefined : chosenTask;
  const detailMembers =
    directory.get(selected?.workspaceId ?? workspaceId) ?? [];
  const rows = rowsForList(
      list.id,
      [...knownTasks.values()],
      [...knownCompletions.values()],
      accountId,
      now,
      view.zoneOf,
    ),
    today = floatingTimeAt(now, view.zone).date;
  const groups = new Map<string, TaskRow[]>();
  for (const row of rows) {
    const group =
      list.id === 'completed' && row.completion
        ? floatingTimeAt(Date.parse(row.completion.completedAt), view.zone).date
        : list.id === 'today'
          ? taskDueState(row.task, now, view.zoneOf(row.task)) === 'overdue'
            ? 'Overdue'
            : 'Today'
          : list.id === 'upcoming'
            ? (row.task.due?.date ?? '')
            : '';
    const groupRows = groups.get(group) ?? [];
    groupRows.push(row);
    groups.set(group, groupRows);
  }
  const neighbours = orderNeighbours(rows.map(({ task }) => task));
  const latest = new Map<string, string>();
  for (const { task, completion } of rows) {
    if (completion && !latest.has(task.id)) latest.set(task.id, completion.id);
  }
  const ids = () => ({
    mutationId: generateUUID(),
    deviceId: view.store?.deviceId ?? '',
  });
  async function enqueue(target: string, command: QueuedTaskCommand) {
    const targetRole = target && scope.roles.get(target);
    if (!view.store || !target || !targetRole || targetRole === 'viewer')
      throw new Error('This workspace is read only.');
    await view.store.tasks.enqueue(accountId, target, command);
  }
  function act(target: string, command: QueuedTaskCommand) {
    return enqueue(target, command).catch(() => {
      setFailure('The task change could not be saved on this device.');
    });
  }
  function update(task: Task, command: UpdateTaskInput['command']) {
    return act(task.workspaceId, {
      operation: 'updateTask',
      taskId: task.id,
      body: { ...ids(), seenRevision: task.revision, command },
    });
  }
  function complete(task: Task, completion?: TaskCompletion) {
    return act(
      task.workspaceId,
      completion
        ? {
            operation: 'reopenTask',
            taskId: task.id,
            body: {
              ...ids(),
              seenRevision: task.revision,
              completionId: completion.id,
            },
          }
        : {
            operation: 'completeTask',
            taskId: task.id,
            body: {
              ...ids(),
              seenRevision: task.revision,
              completionId: generateUUID(),
              occurrenceId: task.occurrenceId,
            },
          },
    );
  }
  const dragging = useRef<Task | null>(null);
  const canMove = (task: Task) =>
    !!scope.roles.get(task.workspaceId) &&
    scope.roles.get(task.workspaceId) !== 'viewer' &&
    ['today', 'upcoming', 'inbox'].includes(list.id);
  function move(source: Task, target: Task) {
    if (!canMove(source) || !sameOrderGroup(source, target)) return;
    const changes = reorderTasks(
      rows.map((row) => row.task),
      source,
      target,
    );
    if (!view.store) return;
    const commands = changes.map(({ task, position }): QueuedTaskCommand => ({
      operation: 'updateTask',
      taskId: task.id,
      body: {
        ...ids(),
        seenRevision: task.revision,
        command: { kind: 'reorder', position },
      },
    }));
    void view.store.tasks
      .enqueueBatch(accountId, source.workspaceId, commands)
      .catch(() =>
        setFailure('The new order could not be saved on this device.'),
      );
  }
  const closeAdd = () => {
    setAdding(false);
    if (query.has('add')) {
      const next = createSearchParams(query);
      next.delete('add');
      setQuery(next, { replace: true });
    }
  };
  const add = () => setAdding(true);
  const editor =
    adding && view.store ? (
      <TaskEditor
        accountId={accountId}
        deviceId={view.store.deviceId}
        members={people}
        zone={view.zone}
        initialDate={list.id === 'today' ? today : ''}
        close={closeAdd}
        save={(body) => enqueue(workspaceId, { operation: 'createTask', body })}
      />
    ) : null;
  const closeDetails = () => {
    setChosen(null);
    if (requestedTask) {
      const next = createSearchParams(query);
      next.delete('task');
      setQuery(next, { replace: true });
    }
    detailOpener.current?.focus();
  };
  const details = selected ? (
    <TaskDetails
      key={selected.workspaceId + selected.id}
      task={selected}
      zone={view.zoneOf(selected)}
      workspaceName={scope.names.get(selected.workspaceId) ?? ''}
      accountId={accountId}
      complete={() => complete(selected)}
      phone={!!side.drawer}
      overlay={side.overlay}
      close={closeDetails}
      members={detailMembers}
      readOnly={scope.roles.get(selected.workspaceId) === 'viewer'}
      write={(c) => update(selected, c)}
      trash={() =>
        act(selected.workspaceId, {
          operation: 'trashTask',
          taskId: selected.id,
          body: {
            ...ids(),
            seenRevision: selected.revision,
            trashToken: generateUUID(),
          },
        })
      }
    />
  ) : null;
  const addButton = !readOnly && (
    <Button variant="ghost" onClick={add} icon={<PlusIcon />}>
      Add task
    </Button>
  );
  return (
    <Page
      emptyState={
        !adding && !view.loading && !view.failed && !rows.length ? (
          <EmptyState
            icon={<TaskListIcon />}
            title={
              list.id === 'today'
                ? 'Nothing left for today'
                : 'No tasks in this list'
            }
            description={
              list.id === 'today'
                ? 'New tasks with a deadline today show here. Tasks without a deadline go to Inbox.'
                : undefined
            }
            action={addButton}
          />
        ) : null
      }
    >
      <PageHeader
        title={list.label}
        description={list.id === 'today' ? dayLabel(today, true) : undefined}
        count={view.loading ? undefined : rows.length}
      />
      {(view.failed || failure) && (
        <Notice
          tone="problem"
          message={failure || 'The tasks could not be read from this device.'}
        />
      )}
      {view.loading && (
        <LoadingState shape="list" rows={4} label="Loading tasks" />
      )}
      {[...groups]
        .sort(([a], [b]) => (a === 'Overdue' ? -1 : b === 'Overdue' ? 1 : 0))
        .map(([group, items]) => (
          <Stack as="section" gap={1} key={group}>
            {group && (
              <SectionHeading
                label={
                  /^\d{4}-\d{2}-\d{2}$/.test(group)
                    ? dayLabel(group, true)
                    : group
                }
                count={items.length}
                danger={group === 'Overdue'}
                action={
                  group === 'Overdue' && !readOnly ? (
                    <Button
                      variant="ghost"
                      size="compact"
                      onClick={() => {
                        void Promise.all(
                          items
                            .filter(
                              ({ task }) =>
                                scope.roles.get(task.workspaceId) !== 'viewer',
                            )
                            .map(({ task }) =>
                              update(task, {
                                kind: 'edit',
                                fields: {
                                  due: {
                                    ...task.due,
                                    date: floatingTimeAt(now, view.zoneOf(task))
                                      .date,
                                  },
                                },
                                ...(task.repeat
                                  ? { nextOccurrenceId: generateUUID() }
                                  : {}),
                              }),
                            ),
                        );
                      }}
                    >
                      Move to today
                    </Button>
                  ) : null
                }
              />
            )}
            {items.map(({ task, completion }) => {
              const adjacent = canMove(task) ? neighbours.get(task) : undefined;
              const { before, after } = adjacent ?? {};
              const assignee = directory
                .get(task.workspaceId)
                ?.find((member) => member.accountId === task.assigneeId);
              return (
                <Inline
                  key={task.workspaceId + (completion?.id ?? task.id)}
                  draggable={!!adjacent}
                  onDragStart={(event) => {
                    dragging.current = task;
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData(
                      'application/x-notesapp-task',
                      task.id,
                    );
                  }}
                  onDragEnd={() => {
                    dragging.current = null;
                  }}
                  onDragOver={(event) => {
                    if (
                      dragging.current &&
                      canMove(task) &&
                      sameOrderGroup(dragging.current, task)
                    )
                      event.preventDefault();
                  }}
                  onDrop={(event) => {
                    const source = dragging.current;
                    dragging.current = null;
                    if (source) {
                      event.preventDefault();
                      move(source, task);
                    }
                  }}
                  gap={2}
                  className={rowClassName({
                    current:
                      selected?.id === task.id &&
                      selected.workspaceId === task.workspaceId,
                  })}
                >
                  <TaskCheck
                    task={task}
                    completed={!!completion}
                    disabled={
                      scope.roles.get(task.workspaceId) === 'viewer' ||
                      (!!completion && latest.get(task.id) !== completion.id)
                    }
                    change={() => void complete(task, completion)}
                  />
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={(e) => {
                      detailOpener.current = e.currentTarget;
                      setChosen({ workspaceId: task.workspaceId, id: task.id });
                      side.open?.(e.currentTarget);
                    }}
                  >
                    <Stack gap={0.5}>
                      <span className="text-body text-strong">
                        {task.title}
                      </span>
                      {task.description && (
                        <span className="truncate text-secondary text-muted">
                          {task.description}
                        </span>
                      )}
                      <TaskFacts
                        task={task}
                        completion={completion}
                        now={now}
                        zone={view.zoneOf(task)}
                        workspace={
                          scope.all
                            ? scope.names.get(task.workspaceId)
                            : undefined
                        }
                      />
                    </Stack>
                  </button>
                  {task.assigneeId && task.assigneeId !== accountId && (
                    <span aria-label={assignee?.name ?? 'Assigned member'}>
                      {initialOf(assignee?.name ?? 'Member')}
                    </span>
                  )}
                  {!!adjacent && (
                    <Menu
                      trigger="row-action"
                      label={'Change order of ' + task.title}
                      icon={<MoreIcon />}
                      items={[
                        {
                          id: 'up',
                          label: 'Move up',
                          disabled: !before,
                          onSelect: () => {
                            if (before) move(task, before);
                          },
                        },
                        {
                          id: 'down',
                          label: 'Move down',
                          disabled: !after,
                          onSelect: () => {
                            if (after) move(task, after);
                          },
                        },
                      ]}
                    />
                  )}
                </Inline>
              );
            })}
          </Stack>
        ))}
      {list.id === 'completed' && !history.finished && (
        <Button
          variant="ghost"
          disabled={history.busy}
          onClick={() => void history.more()}
        >
          {history.busy ? 'Loading completions' : 'Load older completions'}
        </Button>
      )}
      {history.failed && (
        <Notice
          tone="problem"
          message="Older completions could not be read. Check the connection and try again."
        />
      )}
      {!adding && rows.length > 0 && addButton}
      {side.drawer ? (
        <>
          <Dialog
            open={adding}
            fillSheet
            onClose={closeAdd}
            title="Add task"
            titleId="task-add-heading"
          >
            <DialogBody>
              <Suspense
                fallback={
                  <LoadingState
                    shape="list"
                    rows={2}
                    label="Loading task editor"
                  />
                }
              >
                {editor}
              </Suspense>
            </DialogBody>
          </Dialog>
          <Dialog
            open={!!selected}
            fillSheet
            onClose={closeDetails}
            title={
              selected
                ? (scope.names.get(selected.workspaceId) ?? 'Task details')
                : 'Task details'
            }
            titleId="task-sheet-heading"
          >
            <DialogBody>
              <Suspense
                fallback={
                  <LoadingState
                    shape="list"
                    rows={2}
                    label="Loading task details"
                  />
                }
              >
                {details}
              </Suspense>
            </DialogBody>
          </Dialog>
        </>
      ) : (
        <>
          <Suspense
            fallback={
              <LoadingState shape="list" rows={2} label="Loading task editor" />
            }
          >
            {editor}
          </Suspense>
          <FrameSide>
            <Suspense
              fallback={
                <LoadingState
                  shape="list"
                  rows={2}
                  label="Loading task details"
                />
              }
            >
              {details}
            </Suspense>
          </FrameSide>
        </>
      )}
    </Page>
  );
}
