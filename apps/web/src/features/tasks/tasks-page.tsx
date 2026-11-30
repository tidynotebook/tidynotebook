import { lazy, Suspense, useContext, useEffect, useRef, useState } from 'react';
import {
  createSearchParams,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router';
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
import { useDocumentTitle } from '../../shell/document-title.ts';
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
    [editorKey, resetEditor] = useState(0),
    [failure, setFailure] = useState('');
  const scope = useTaskScope(workspaceId, list.id, view);
  const accountId = view.account?.accountId ?? '';
  const directory = useTaskDirectory();
  const people =
    directory.get(workspaceId) ??
    (view.account
      ? [{ accountId, name: view.account.name || 'You', timeZone: view.zone }]
      : []);
  const navigate = useNavigate();
  const location = useLocation();
  const requestedTask = useParams().taskId ?? query.get('task');
  const detailOpener = useRef<HTMLElement | null>(null);
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (query.has('add')) setAdding(true);
  }, [query]);
  useEffect(() => {
    if (!requestedTask) {
      opened.current = null;
      return;
    }
    if (opened.current === location.key || side.drawer) return;
    const opener = detailOpener.current ?? document.activeElement;
    if (opener instanceof HTMLElement && side.open) {
      opened.current = location.key;
      side.open(opener);
    }
  }, [requestedTask, location.key, side]);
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
  const readOnly = !view.role || view.role === 'viewer';
  const cachedTask = requestedTask
    ? knownTasks.get(workspaceId + requestedTask)
    : undefined;
  const fromNotification = query.get('notification') === '1';
  const localTask = fromNotification ? undefined : cachedTask;
  const [attempt, retry] = useState(0);
  const [linked, setLinked] = useState<{
    retryable: boolean;
    navigation: string;
    accountId: string;
    task: Task | null;
  } | null>(null);
  useEffect(() => {
    if (localTask || !requestedTask || view.loading || !view.role) return;
    const controller = new AbortController();
    function finish(task: Task | null, retryable = false) {
      if (!controller.signal.aborted)
        setLinked({ retryable, navigation: location.key, accountId, task });
    }
    void import('./verify-task-link.ts')
      .then(({ verifyTaskLink }) =>
        verifyTaskLink(workspaceId, requestedTask, controller.signal, finish),
      )
      .catch(() => finish(null, true));
    return () => controller.abort();
  }, [
    accountId,
    location.key,
    attempt,
    localTask,
    requestedTask,
    view.loading,
    view.role,
    workspaceId,
  ]);
  const verified =
    linked?.navigation === location.key &&
    linked.accountId === accountId &&
    view.role
      ? linked
      : null;
  const chosenTask =
    localTask ??
    (verified?.task &&
    cachedTask &&
    cachedTask.revision > verified.task.revision
      ? cachedTask
      : verified?.task);
  const selected = chosenTask?.trashedAt ? undefined : chosenTask;
  useDocumentTitle(selected?.title ?? list.label);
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
  function moveRowFocus(
    button: HTMLElement,
    direction: number,
    removing = false,
  ) {
    const main = button.closest('main');
    const buttons = Array.from(
      main?.querySelectorAll<HTMLButtonElement>('button[data-task-list-row]') ??
        [],
    );
    const current = button
      .closest('[data-task-row]')
      ?.querySelector('button[data-task-list-row]');
    const index = buttons.findIndex((row) => row === current);
    const next =
      buttons[index + direction] ??
      (removing ? buttons[index - direction] : undefined);
    if (next) next.focus();
    else if (removing)
      main?.querySelector<HTMLElement>('[data-add-task]')?.focus();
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
      next.delete('title');
      setQuery(next, { replace: true });
    }
  };
  const add = () => setAdding(true);
  const editor =
    adding && view.store ? (
      <TaskEditor
        key={editorKey + ':' + (query.get('title') ?? '')}
        initialTitle={editorKey === 0 ? (query.get('title') ?? '') : ''}
        workspaceName={scope.names.get(workspaceId) ?? 'Workspace'}
        created={() => resetEditor((k) => k + 1)}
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
    if (location.state?.taskDetailsOpenedHere === true) void navigate(-1);
    else
      void navigate('/w/' + workspaceId + '/tasks/' + list.id, {
        replace: true,
      });
    detailOpener.current?.focus();
  };
  const selectedCompletion =
    selected?.state === 'completed'
      ? Array.from(knownCompletions.values()).find(
          (entry) =>
            entry.workspaceId === selected.workspaceId &&
            entry.taskId === selected.id &&
            entry.occurrenceId === selected.occurrenceId,
        )
      : undefined;
  const details = selected ? (
    <TaskDetails
      list={list.id}
      key={selected.workspaceId + selected.id}
      task={selected}
      zone={view.zoneOf(selected)}
      workspaceName={scope.names.get(selected.workspaceId) ?? ''}
      accountId={accountId}
      completion={selectedCompletion}
      complete={() => complete(selected, selectedCompletion)}
      copy={async () => {
        const occurrenceId = generateUUID(),
          id = generateUUID();
        const { writableRepeat } = await import('./input.ts');
        try {
          await enqueue(selected.workspaceId, {
            operation: 'createTask',
            body: {
              ...ids(),
              id,
              occurrenceId,
              position: generateUUID(),
              title: selected.title,
              description: selected.description,
              due: selected.due,
              priority: selected.priority,
              assigneeId: selected.assigneeId,
              repeat: selected.repeat ? writableRepeat(selected.repeat) : null,
              reminders: selected.reminders
                .filter((r) => r.kind !== 'absolute' || !r.spent)
                .map((r) =>
                  r.kind === 'absolute'
                    ? { ...r, id: generateUUID(), occurrenceId }
                    : { ...r, id: generateUUID() },
                ),
            },
          });
          void navigate(
            '/w/' + selected.workspaceId + '/tasks/' + list.id + '/' + id,
            {
              replace: true,
              state: {
                taskDetailsOpenedHere:
                  location.state?.taskDetailsOpenedHere === true,
              },
            },
          );
        } catch {
          setFailure('The copy could not be saved on this device.');
        }
      }}
      phone={!!side.drawer}
      overlay={side.overlay}
      close={closeDetails}
      members={detailMembers}
      readOnly={
        !scope.roles.get(selected.workspaceId) ||
        scope.roles.get(selected.workspaceId) === 'viewer'
      }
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
    <Button
      className="self-start"
      variant="ghost"
      data-add-task=""
      onClick={add}
      icon={<PlusIcon />}
    >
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
      {requestedTask && !localTask && verified && !selected && (
        <Notice
          message={
            verified.retryable
              ? 'Connect to check access to this task.'
              : 'This task is unavailable.'
          }
        >
          {verified.retryable && (
            <Button variant="secondary" onClick={() => retry((n) => n + 1)}>
              Try again
            </Button>
          )}
        </Notice>
      )}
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
                  <Inline as="span" gap={2}>
                    {/^\d{4}-\d{2}-\d{2}$/.test(group)
                      ? dayLabel(group, true)
                      : group}
                    <span className="text-secondary text-muted">
                      {items.length}
                    </span>
                  </Inline>
                }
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
                  data-task-row=""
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
                  className={
                    'border-b border-edge-subtle last:border-b-0 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-focus ' +
                    rowClassName({
                      current:
                        selected?.id === task.id &&
                        selected.workspaceId === task.workspaceId,
                    })
                  }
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
                    data-task-list-row=""
                    className="min-w-0 flex-1 text-left focus-visible:outline-none"
                    onKeyDown={(event) => {
                      if (
                        event.key === 'ArrowDown' ||
                        event.key === 'ArrowUp'
                      ) {
                        event.preventDefault();
                        moveRowFocus(
                          event.currentTarget,
                          event.key === 'ArrowDown' ? 1 : -1,
                        );
                      } else if (event.key === ' ' && !event.repeat) {
                        event.preventDefault();
                        if (
                          scope.roles.get(task.workspaceId) !== 'viewer' &&
                          (!completion || latest.get(task.id) === completion.id)
                        ) {
                          moveRowFocus(event.currentTarget, 1, true);
                          void complete(task, completion);
                        }
                      }
                    }}
                    onClick={(e) => {
                      detailOpener.current = e.currentTarget;
                      if (requestedTask !== task.id)
                        void navigate(
                          '/w/' +
                            task.workspaceId +
                            '/tasks/' +
                            list.id +
                            '/' +
                            task.id,
                          {
                            state: { taskDetailsOpenedHere: true },
                            replace: !!requestedTask,
                          },
                        );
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
            narrowSheet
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
            narrowSheet
            headerActions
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
