import {
  lazy,
  Suspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { isApplicationLaunch } from '../../lib/daily-note.ts';
import type { TaskCompletionContext } from '../../lib/task-completion-selection.ts';
import {
  createSearchParams,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router';
import type { CreateTaskInput, UpdateTaskInput } from '@notesapp/api-client';
import { useTaskDirectory } from './members.tsx';
import type { newTaskDestination } from './input.ts';
import {
  floatingTimeAt,
  generateUUID,
  reopenTask,
  taskDueState,
  type Task,
  type TaskCompletion,
} from '@notesapp/core';
import type { QueuedTaskCommand } from '@notesapp/sync';
import {
  Button,
  CheckCircleIcon,
  Dialog,
  DialogBody,
  EmptyState,
  FrameSide,
  FrameSideTarget,
  LoadingState,
  Notice,
  Page,
  PageHeader,
  PlusIcon,
  SectionHeading,
  Stack,
  TaskListIcon,
  Toast,
} from '@notesapp/ui';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { useNow } from '../../shell/now.ts';
import { dayLabel } from './date-labels.ts';
import { useTaskScope } from './scope.ts';
import { useTasks } from './use-tasks.ts';
import {
  groupTaskRows,
  rowsForList,
  taskDestination,
  taskLists,
  type TaskRow,
} from './lists.ts';
import { taskPath } from './action-menu.tsx';
import { TaskListRow } from './task-list-row.tsx';
import { closesDetails } from './details-dismiss.ts';
import { TaskSortMenu } from './sort-menu.tsx';
import { useTaskListSort } from './use-list-sort.ts';
import { FirstNoteInvitation } from '../notes/first-note-invitation.tsx';
import type { CompletionHistory } from './completed.ts';
import { completeTaskFromList } from './complete.ts';
import {
  createCompletionFeedback,
  taskKey,
  tasksDuringCompletion,
  type CompletionFeedback,
} from './completion-feedback.ts';
import { TaskCompletionToast } from './completion-toast.tsx';
import type { RowDraft } from './editor.tsx';
import { editAnchor, keepEditedRow, type EditAnchor } from './edit-anchor.ts';
const TaskComposer = lazy(async () => ({
  default: (await import('./editor.tsx')).TaskComposer,
}));
const TaskInlineEditor = lazy(async () => ({
  default: (await import('./editor.tsx')).TaskInlineEditor,
}));
const TaskDetails = lazy(async () => ({
  default: (await import('./details.tsx')).TaskDetails,
}));
const CompletedTaskHistory = lazy(async () => ({
  default: (await import('./completed.ts')).CompletedTaskHistory,
}));
const TaskRefusalNotice = lazy(() => import('./task-refusal-notice.tsx'));

function TaskRowMotion({
  phase,
  heading = false,
  children,
}: {
  phase: 'checked' | 'leaving' | 'hidden' | 'restoring' | undefined;
  heading?: boolean;
  children: ReactNode;
}) {
  return (
    <div data-task-motion={phase ?? ''} inert={phase === 'leaving'}>
      <div data-task-motion-content="">
        <div data-task-motion-space={heading ? 'heading' : 'row'}>
          {children}
        </div>
      </div>
    </div>
  );
}

/** The key of an open row in the edit anchor; a completion is never edited. */
const editRowKey = ({ task, completion }: TaskRow) =>
  completion ? '' : task.workspaceId + task.id;

/** A menu or a picker that is open over the page. */
const openPopup = '[aria-haspopup][aria-expanded="true"], [role="menu"]';

export function TasksView() {
  const params = useParams(),
    workspaceId = params.workspaceId ?? '',
    list = taskLists.find((list) => list.id === params.list) ?? taskLists[1];
  const [, refresh] = useState(0);
  const [feedback] = useState(() =>
    createCompletionFeedback(
      () => refresh((value) => value + 1),
      () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    ),
  );
  useEffect(() => () => feedback.clear(), [feedback]);
  return (
    <>
      <TaskListPage
        key={workspaceId + list.id}
        workspaceId={workspaceId}
        list={list}
        feedback={feedback}
      />
      <TaskCompletionToast feedback={feedback} />
    </>
  );
}
type TaskListProps = {
  workspaceId: string;
  list: (typeof taskLists)[number];
  feedback: CompletionFeedback;
};

function TaskListPage(props: TaskListProps) {
  const view = useTasks(props.workspaceId);
  if (props.list.id !== 'completed')
    return <TaskListContent {...props} view={view} />;
  return (
    <Suspense
      fallback={<LoadingState shape="list" rows={4} label="Loading tasks" />}
    >
      <CompletedTaskHistory
        store={view.store}
        accountId={view.account?.accountId ?? ''}
        workspaceId={props.workspaceId}
        recent={view.completions}
        loading={view.loading || view.failed}
      >
        {(history) => (
          <TaskListContent {...props} view={view} history={history} />
        )}
      </CompletedTaskHistory>
    </Suspense>
  );
}

function TaskListContent({
  workspaceId,
  list,
  view,
  history,
  feedback,
}: TaskListProps & {
  view: ReturnType<typeof useTasks>;
  history?: CompletionHistory;
}) {
  const now = useNow(),
    side = useContext(FrameSideTarget),
    [query, setQuery] = useSearchParams();
  const completedList = list.id === 'completed';
  const sort = useTaskListSort(list.id);
  const [adding, setAdding] = useState(
      () => !completedList && query.has('add'),
    ),
    [editorKey, resetEditor] = useState(0),
    [failure, setFailure] = useState('');
  const [linkMessage, setLinkMessage] = useState('');
  const [changeMessage, setChangeMessage] = useState<{ text: string } | null>(
    null,
  );
  const [olderLoad, setOlderLoad] = useState<{
    focus: boolean;
    ids: readonly string[];
  } | null>(null);
  const [olderMessage, setOlderMessage] = useState('');
  const olderButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!changeMessage) return;
    const timeout = window.setTimeout(() => setChangeMessage(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [changeMessage]);
  const [addedTo, setAddedTo] =
    useState<ReturnType<typeof newTaskDestination>>(null);
  useEffect(() => {
    if (!addedTo) return;
    const timeout = window.setTimeout(() => setAddedTo(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [addedTo]);
  const scope = useTaskScope(workspaceId, list.id, view);
  const accountId = view.account?.accountId ?? '';
  const directory = useTaskDirectory();
  const navigate = useNavigate();
  const location = useLocation();
  const requestedTask = useParams().taskId ?? query.get('task');
  const addButton = useRef<HTMLButtonElement>(null);
  const restoreAddFocus = useRef(false);
  useLayoutEffect(() => {
    if (adding || !restoreAddFocus.current) return;
    restoreAddFocus.current = false;
    addButton.current?.focus();
  }, [adding]);
  const detailOpener = useRef<HTMLElement | null>(null);
  const [editingRow, setEditingRow] = useState<string | null>(null);
  const [editStart, setEditStart] = useState<EditAnchor<TaskRow> | null>(null);
  const rowDraft = useRef<{ key: string; draft: RowDraft } | null>(null);
  useEffect(() => {
    if (rowDraft.current?.key !== editingRow) rowDraft.current = null;
  }, [editingRow]);
  const restoreRowFocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    const key = restoreRowFocus.current;
    if (editingRow !== null || key === null) return;
    restoreRowFocus.current = null;
    const row = document.querySelector<HTMLButtonElement>(
      `[data-task-row="${CSS.escape(key)}"] button[data-task-list-row]`,
    );
    const heading = document.querySelector<HTMLElement>('main h1');
    if (row) row.focus();
    else if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }, [editingRow]);
  const completionContext = useMemo<TaskCompletionContext>(
    () => ({ intent: null, flush: null }),
    [location.key],
  );
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!completedList && query.has('add')) {
      setAdding(true);
      document.getElementById('task-title')?.focus();
    }
  }, [completedList, query, location.key]);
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
  const knownTasks = new Map(scope.tasks.map((task) => [taskKey(task), task]));
  const knownCompletions = new Map(
    view.completions.map((item) => [item.id, item]),
  );
  if (history) {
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
  useLayoutEffect(() => {
    feedback.observe(knownTasks, scope.unapplied);
  });
  const readOnly = !view.role || view.role === 'viewer';
  const cachedTask = requestedTask
    ? knownTasks.get(workspaceId + requestedTask)
    : undefined;
  const fromNotification = query.get('notification') === '1';
  const localTask = fromNotification ? undefined : cachedTask;
  const needsTaskRead = !localTask?.createdAt;
  const [attempt, retry] = useState(0);
  const [linked, setLinked] = useState<{
    retryable: boolean;
    navigation: string;
    accountId: string;
    task: Task | null;
  } | null>(null);
  useEffect(() => {
    if (!needsTaskRead || !requestedTask || view.loading || !view.role) return;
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
    needsTaskRead,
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
  const detailAttempt =
    chosenTask && feedback.attempts.get(taskKey(chosenTask));
  const checkingDetail =
    detailAttempt?.phase === 'checked' || detailAttempt?.phase === 'leaving';
  const selected = chosenTask?.trashedAt
    ? undefined
    : checkingDetail || detailAttempt?.phase === 'restoring'
      ? detailAttempt.task
      : chosenTask;
  useDocumentTitle(selected?.title ?? list.label);
  const detailMembers =
    directory.get(selected?.workspaceId ?? workspaceId) ?? [];
  const completions = [...knownCompletions.values()];
  const listRows = (tasks: readonly Task[]) =>
    rowsForList(
      list.id,
      tasks,
      completions,
      accountId,
      now,
      view.zoneOf,
      sort.sort,
    );
  const openRows = listRows([...knownTasks.values()]);
  const rows =
    completedList || !feedback.attempts.size
      ? openRows
      : listRows(tasksDuringCompletion(knownTasks, feedback.attempts));
  const today = floatingTimeAt(now, view.zone).date;
  const groups = groupTaskRows(list.id, rows, now, view.zone, view.zoneOf);
  const shownGroups = keepEditedRow(
    groups,
    editingRow !== null && editStart?.key === editingRow ? editStart : null,
    editRowKey,
  );
  const openGroups =
    rows === openRows
      ? null
      : new Map(groupTaskRows(list.id, openRows, now, view.zone, view.zoneOf));
  const latest = new Map<string, string>();
  for (const { task, completion } of rows) {
    if (completion && !latest.has(task.id)) latest.set(task.id, completion.id);
  }
  const ids = (mutationId = generateUUID()) => ({
    mutationId,
    deviceId: view.store?.deviceId ?? '',
  });
  async function enqueue(target: string, command: QueuedTaskCommand) {
    const role = target && scope.roles.get(target);
    if (!view.store || !target || !role || role === 'viewer')
      throw new Error('This workspace is read only.');
    await view.store.tasks.enqueue(accountId, target, command);
    return role;
  }
  async function saveNewTask(target: string, body: CreateTaskInput) {
    const { newTaskDestination } = await import('./input.ts');
    const role = await enqueue(target, { operation: 'createTask', body });
    setAddedTo(
      newTaskDestination(
        body,
        accountId,
        target,
        role,
        list.id,
        scope.all ? null : workspaceId,
        view.zone,
        view.zoneOf,
      ),
    );
  }
  async function act(target: string, command: QueuedTaskCommand) {
    try {
      await enqueue(target, command);
      return true;
    } catch {
      setFailure('The task change could not be saved on this device.');
      return false;
    }
  }
  function update(
    task: Task,
    command: UpdateTaskInput['command'],
    seenRevision = task.revision,
  ) {
    return act(task.workspaceId, {
      operation: 'updateTask',
      taskId: task.id,
      body: { ...ids(), seenRevision, command },
    });
  }
  async function moveToToday(items: readonly TaskRow[]) {
    const instant = Date.now();
    const moved = await Promise.all(
      items.map(async ({ task }) => {
        const role = scope.roles.get(task.workspaceId);
        if (!role || role === 'viewer' || !task.due) return false;
        const zone = view.zoneOf(task);
        const due = { ...task.due, date: floatingTimeAt(instant, zone).date };
        if (due.date === task.due.date) return false;
        const saved = await update(task, {
          kind: 'edit',
          fields: { due },
          nextOccurrenceId: generateUUID(),
        });
        return (
          saved && taskDueState({ ...task, due }, instant, zone) === 'today'
        );
      }),
    );
    const count = moved.filter(Boolean).length;
    if (count > 0) {
      setChangeMessage({
        text:
          count === 1
            ? 'Moved 1 task to Today.'
            : `Moved ${count} tasks to Today.`,
      });
    }
  }
  function rowFocusTarget(
    button: HTMLElement,
    direction: number,
    removing?: 'row' | 'task',
  ) {
    const current = button.closest<HTMLElement>('[data-task-row]');
    const rows = Array.from(
      button
        .closest('main')
        ?.querySelectorAll<HTMLElement>('[data-task-row]') ?? [],
    ).filter(
      (row) =>
        row === current ||
        (!row.closest('[inert]') &&
          (removing !== 'task' ||
            row.dataset.taskRow !== current?.dataset.taskRow)),
    );
    const index = rows.findIndex((row) => row === current);
    const next =
      rows[index + direction] ??
      (removing ? rows[index - direction] : undefined);
    return (
      next?.querySelector<HTMLButtonElement>('button[data-task-list-row]') ??
      (removing ? addButton.current : null)
    );
  }
  async function complete(
    task: Task,
    completion?: TaskCompletion,
    trigger?: HTMLButtonElement,
  ) {
    const focused = trigger === document.activeElement ? trigger : undefined;
    const heading = focused?.closest('main')?.querySelector('h1');
    function moveFocus(next: HTMLButtonElement | null | undefined) {
      if (
        !focused ||
        (document.activeElement !== focused &&
          (focused.isConnected || document.activeElement !== document.body))
      )
        return;
      if (next?.isConnected && !next.disabled) next.focus();
      else if (heading?.isConnected) {
        heading.tabIndex = -1;
        heading.focus();
      }
    }
    const reopenCommand = (
      completionId: string,
      mutationId?: string,
    ): QueuedTaskCommand => ({
      operation: 'reopenTask',
      taskId: task.id,
      body: { ...ids(mutationId), seenRevision: task.revision, completionId },
    });
    if (completion) {
      const next = focused && rowFocusTarget(focused, 1, 'row');
      const saved = await act(task.workspaceId, reopenCommand(completion.id));
      const role = scope.roles.get(task.workspaceId);
      if (saved && role) {
        const result = reopenTask(task, completion, completion.id, role);
        if (result.kind === 'reopened') {
          const destination = taskDestination(
            result.task,
            list.id,
            scope.all ? null : workspaceId,
            accountId,
            Date.now(),
            view.zoneOf,
          );
          if (destination) {
            setChangeMessage({ text: `Reopened in ${destination.label}.` });
          }
        }
      }
      if (saved) moveFocus(next);
      return saved;
    }
    const attempt = feedback.attempts.get(taskKey(task));
    if (attempt?.phase === 'checked' || attempt?.phase === 'leaving')
      return feedback.undo(attempt, generateUUID());
    const completionId = generateUUID();
    const commandIds = ids();
    const clearIntent = () => {
      if (completionContext.intent?.completionIds.includes(completionId))
        completionContext.intent = null;
    };
    return feedback.start({
      task,
      completionId,
      mutationId: commandIds.mutationId,
      async save() {
        try {
          return await completeTaskFromList(
            task,
            completionId,
            commandIds,
            enqueue,
            {
              selected,
              groups,
              context: completionContext,
            },
          );
        } catch {
          clearIntent();
          setFailure('The task change could not be saved on this device.');
          return false;
        }
      },
      async reopen(mutationId) {
        try {
          await enqueue(
            task.workspaceId,
            reopenCommand(completionId, mutationId),
          );
          clearIntent();
          return true;
        } catch {
          if (feedback.notice?.completionId !== completionId)
            setFailure('The task change could not be saved on this device.');
          return false;
        }
      },
      onExit() {
        if (focused) moveFocus(rowFocusTarget(focused, 1, 'row'));
      },
    });
  }
  const closeAdd = (restoreFocus: boolean) => {
    restoreAddFocus.current = restoreFocus;
    setAdding(false);
    setAddedTo(null);
    resetEditor(0);
    if (query.has('add')) {
      const next = createSearchParams(query);
      next.delete('add');
      next.delete('title');
      setQuery(next, { replace: true });
    }
  };
  const editor =
    adding && !readOnly && view.store ? (
      <Suspense
        fallback={
          <LoadingState shape="list" rows={2} label="Loading task editor" />
        }
      >
        <TaskComposer
          editorKey={editorKey}
          addedTo={addedTo}
          initialTitle={editorKey === 0 ? (query.get('title') ?? '') : ''}
          workspaceId={workspaceId}
          workspaces={
            scope.all
              ? Array.from(scope.names, ([id, name]) => ({ id, name })).filter(
                  ({ id }) => scope.roles.get(id) !== 'viewer',
                )
              : []
          }
          created={() => resetEditor((k) => k + 1)}
          accountId={accountId}
          deviceId={view.store.deviceId}
          self={{
            accountId,
            name: view.account?.name || view.account?.email || 'Me',
            timeZone: view.zone,
          }}
          zone={view.zone}
          initialDate={list.id === 'today' ? today : ''}
          close={closeAdd}
          save={saveNewTask}
        />
      </Suspense>
    ) : null;
  const closeDetails = () => {
    if (location.state?.taskDetailsOpenedHere === true) void navigate(-1);
    else
      void navigate('/w/' + workspaceId + '/tasks/' + list.id, {
        replace: true,
      });
    detailOpener.current?.focus();
  };
  const taskReadOnly = (task: Task) => {
    const role = scope.roles.get(task.workspaceId);
    return !role || role === 'viewer';
  };
  async function copyTask(task: Task, opener?: Element | null) {
    try {
      const { copyTaskInput } = await import('./input.ts');
      const body = copyTaskInput(task, ids());
      await enqueue(task.workspaceId, { operation: 'createTask', body });
      if (opener instanceof HTMLElement) detailOpener.current = opener;
      void navigate(taskPath(task.workspaceId, list.id, body.id), {
        replace: !!requestedTask,
        state: {
          taskDetailsOpenedHere:
            !requestedTask || location.state?.taskDetailsOpenedHere === true,
        },
      });
    } catch {
      setFailure('The copy could not be saved on this device.');
    }
  }
  async function trashTask(task: Task, trigger?: Element | null) {
    const opener = trigger instanceof HTMLElement ? trigger : null;
    const row = opener?.closest('[data-task-row]');
    const next = opener && rowFocusTarget(opener, 1, 'task');
    const heading = opener?.closest('main')?.querySelector('h1');
    try {
      await enqueue(task.workspaceId, {
        operation: 'trashTask',
        taskId: task.id,
        body: {
          ...ids(),
          seenRevision: task.revision,
          trashToken: generateUUID(),
        },
      });
      if (selected?.id === task.id && selected.workspaceId === task.workspaceId)
        closeDetails();
      if (
        row?.contains(document.activeElement) ||
        (row && !row.isConnected && document.activeElement === document.body)
      ) {
        if (next?.isConnected) next.focus();
        else if (heading?.isConnected) {
          heading.tabIndex = -1;
          heading.focus();
        }
      }
    } catch {
      setFailure('The task change could not be saved on this device.');
    }
  }
  const rowActions = {
    focusTarget: rowFocusTarget,
    complete,
    open(task: Task, opener: HTMLButtonElement) {
      detailOpener.current = opener;
      if (requestedTask !== task.id)
        void navigate(taskPath(task.workspaceId, list.id, task.id), {
          state: { taskDetailsOpenedHere: true },
          replace: !!requestedTask,
        });
    },
    opensSheet: () => !!side.drawer,
    edit(task: Task) {
      const key = task.workspaceId + task.id;
      // An open edit stays until Save or Cancel, so its draft is not lost.
      if (editingRow !== null && editingRow !== key) {
        document.getElementById('task-edit-title')?.focus();
        return;
      }
      setEditStart(editAnchor(groups, key, editRowKey));
      setEditingRow(key);
    },
    copy: copyTask,
    trash: trashTask,
  };
  const actions = useRef(rowActions);
  useLayoutEffect(() => {
    actions.current = rowActions;
  });
  const docked = !!selected && !side.drawer && !side.overlay;
  const closeOnEmptyClick = useRef(closeDetails);
  closeOnEmptyClick.current = closeDetails;
  useEffect(() => {
    if (!docked) return;
    let press: { x: number; y: number } | null = null;
    function down(event: PointerEvent) {
      // The first press outside an open popup only closes the popup.
      press =
        event.button === 0 &&
        event.isPrimary &&
        !document.querySelector(openPopup)
          ? { x: event.clientX, y: event.clientY }
          : null;
    }
    function click(event: MouseEvent) {
      const start = press;
      press = null;
      if (
        !start ||
        event.detail === 0 ||
        Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4 ||
        !(event.target instanceof Element) ||
        !window.getSelection()?.isCollapsed
      )
        return;
      if (closesDetails(event.target)) closeOnEmptyClick.current();
    }
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('click', click);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('click', click);
    };
  }, [docked]);
  const details = selected ? (
    <TaskDetails
      list={list.id}
      key={selected.workspaceId + selected.id}
      task={selected}
      zone={view.zoneOf(selected)}
      createdAt={selected.createdAt ?? verified?.task?.createdAt}
      displayZone={view.zone}
      now={now}
      workspaceName={scope.names.get(selected.workspaceId) ?? ''}
      accountId={accountId}
      selection={{
        context: completionContext,
        rows,
        knownCompletions,
        detailOpener,
        addButton,
      }}
      checking={checkingDetail}
      complete={async (completion) => {
        await complete(selected, completion);
      }}
      copy={() => void copyTask(selected)}
      phone={!!side.drawer}
      overlay={side.overlay}
      close={closeDetails}
      members={detailMembers}
      readOnly={taskReadOnly(selected)}
      write={(c, revision) => update(selected, c, revision)}
      trash={() => void trashTask(selected)}
    />
  ) : null;
  const empty = !editor && !view.loading && !view.failed && rows.length === 0;
  const showAddButton = !completedList && !readOnly && !editor;
  const showSort = !completedList && rows.length > 0;
  const olderCompletions = history &&
    !view.loading &&
    (history.available || history.failed || (olderLoad && history.busy)) && (
      <Button
        ref={olderButton}
        variant="ghost"
        aria-disabled={history.busy}
        onClick={(event) => {
          if (history.busy) return;
          setOlderMessage('');
          setOlderLoad({
            focus: document.activeElement === event.currentTarget,
            ids: history.more(),
          });
        }}
      >
        {history.busy
          ? 'Loading older completions'
          : history.failed
            ? 'Try again'
            : 'Load older completions'}
      </Button>
    );
  useLayoutEffect(() => {
    if (!olderLoad || history?.busy) return;
    const newRows = rows.filter(
      ({ completion }) => completion && olderLoad.ids.includes(completion.id),
    );
    if (newRows.length > 0) {
      setOlderMessage(
        newRows.length === 1
          ? 'Loaded 1 older completion.'
          : `Loaded ${newRows.length} older completions.`,
      );
    } else if (!history?.failed && !history?.available) {
      setOlderMessage('No more older completions.');
    }
    if (
      olderLoad.focus &&
      !olderButton.current &&
      document.activeElement === document.body
    ) {
      const firstId = newRows[0]?.completion?.id;
      const first = firstId
        ? document.getElementById(`task-completion-${firstId}`)
        : null;
      const target = first ?? document.querySelector<HTMLElement>('main h1');
      if (target) {
        if (!first) target.tabIndex = -1;
        target.focus();
      }
    }
    setOlderLoad(null);
  }, [history?.available, history?.busy, history?.failed, olderLoad, rows]);
  const emptyDescriptions = {
    inbox: 'Tasks without a deadline show here.',
    today:
      'Tasks with a deadline today show here. Tasks without a deadline go to Inbox.',
    upcoming: 'Tasks with a future deadline show here.',
    completed: 'Tasks you complete show here.',
    'assigned-to-me': 'Tasks assigned to you show here.',
    'assigned-to-others': 'Tasks assigned to other people show here.',
  };
  const emptyState = (
    <EmptyState
      icon={
        list.id === 'today' || completedList ? (
          <CheckCircleIcon size={20} />
        ) : (
          <TaskListIcon />
        )
      }
      title={
        list.id === 'today'
          ? 'Nothing left for today'
          : completedList
            ? 'No completed tasks'
            : 'No tasks in this list'
      }
      description={emptyDescriptions[list.id]}
    />
  );
  return (
    <Page
      emptyState={
        !empty ? null : history?.busy && !history.failed ? (
          <LoadingState shape="list" rows={3} label="Loading completions" />
        ) : list.id === 'today' &&
          isApplicationLaunch(location.state) &&
          view.role === 'owner' &&
          view.store !== null &&
          accountId !== '' ? (
          <FirstNoteInvitation
            key={accountId + workspaceId}
            workspaceId={workspaceId}
            accountId={accountId}
            store={view.store}
            onDismiss={() => addButton.current?.focus()}
          >
            {emptyState}
          </FirstNoteInvitation>
        ) : (
          emptyState
        )
      }
    >
      <PageHeader
        title={list.label}
        description={list.id === 'today' ? dayLabel(today, true) : undefined}
        actionAlignment="center"
        actionLayout="inline"
        actions={
          showAddButton || showSort ? (
            <>
              {showSort && (
                <TaskSortMenu
                  list={list.id}
                  sort={sort.sort}
                  setSort={(choice) => void sort.choose(choice)}
                  busy={sort.busy}
                />
              )}
              {showAddButton && (
                <Button
                  ref={addButton}
                  ariaControls="task-line"
                  ariaExpanded={false}
                  disabled={!view.store}
                  onClick={() => setAdding(true)}
                  icon={<PlusIcon />}
                >
                  Add task
                </Button>
              )}
            </>
          ) : undefined
        }
      />
      {editor}
      {changeMessage && (
        <Toast
          message={changeMessage.text}
          onDismiss={() => setChangeMessage(null)}
        />
      )}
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
      {sort.failed && (
        <Notice
          tone="problem"
          message="The sort order could not be saved. Try again."
        />
      )}
      {linkMessage && <Notice message={linkMessage} />}
      {scope.refusals.length > 0 && (
        <Suspense fallback={null}>
          {scope.refusals.map(({ workspaceId: target, count }) => (
            <TaskRefusalNotice
              key={target}
              workspaceId={target}
              count={count}
              workspaceName={
                target === workspaceId ? undefined : scope.names.get(target)
              }
            />
          ))}
        </Suspense>
      )}
      {view.loading && (
        <LoadingState shape="list" rows={4} label="Loading tasks" />
      )}
      {shownGroups.length > 0 && (
        <Stack
          gap={0}
          data-task-groups={shownGroups[0]?.[0] ? 'sections' : 'rows'}
        >
          {shownGroups.map(([group, items]) => {
            const motionOf = ({ task }: TaskRow) => {
              if (completedList) return undefined;
              const attempt = feedback.attempts.get(taskKey(task));
              if (attempt?.phase !== 'restoring' || attempt.animateReturn)
                return attempt?.phase;
            };
            const inGroup = openGroups ? (openGroups.get(group) ?? []) : items;
            const headingMotion = items.every(
              (item) => motionOf(item) === 'leaving',
            )
              ? 'leaving'
              : items.every((item) => motionOf(item) === 'restoring')
                ? 'restoring'
                : undefined;
            return (
              <Stack as="section" gap={0} key={group}>
                {group && (
                  <TaskRowMotion heading phase={headingMotion}>
                    <SectionHeading
                      divider
                      label={
                        /^\d{4}-\d{2}-\d{2}$/.test(group)
                          ? dayLabel(group, true)
                          : group
                      }
                      action={
                        group === 'Overdue' && !readOnly ? (
                          <Button
                            variant="link"
                            textEdge="end"
                            disabled={inGroup.length === 0}
                            onClick={() => void moveToToday(inGroup)}
                          >
                            Move to today
                          </Button>
                        ) : null
                      }
                    />
                  </TaskRowMotion>
                )}
                {items.map((item) => {
                  const { task, completion } = item;
                  const phase = motionOf(item);
                  const leaving = phase === 'leaving';
                  const rowKey = task.workspaceId + task.id;
                  if (
                    !completion &&
                    editingRow === rowKey &&
                    view.store &&
                    !taskReadOnly(task)
                  ) {
                    const closeEditor = (restoreFocus: boolean) => {
                      // An empty key is a task that left the list: the
                      // heading takes the focus in place of its row.
                      const left = restoreRowFocus.current === '';
                      restoreRowFocus.current = !restoreFocus
                        ? null
                        : left
                          ? ''
                          : rowKey;
                      setEditingRow((current) =>
                        current === rowKey ? null : current,
                      );
                    };
                    return (
                      <Suspense
                        key={rowKey}
                        fallback={
                          <LoadingState
                            shape="list"
                            rows={1}
                            label="Loading task editor"
                          />
                        }
                      >
                        <TaskInlineEditor
                          accountId={accountId}
                          deviceId={view.store.deviceId}
                          self={{
                            accountId,
                            name:
                              view.account?.name || view.account?.email || 'Me',
                            timeZone: view.zone,
                          }}
                          zone={view.zone}
                          workspaceId={task.workspaceId}
                          close={closeEditor}
                          existing={{
                            task,
                            zone: view.zoneOf(task),
                            draft: {
                              read: () =>
                                rowDraft.current?.key === rowKey
                                  ? rowDraft.current.draft
                                  : undefined,
                              write: (draft) => {
                                rowDraft.current = { key: rowKey, draft };
                              },
                            },
                            update: async (fields, revision) => {
                              const saved = await update(
                                task,
                                {
                                  kind: 'edit',
                                  fields,
                                  ...(fields.due !== undefined
                                    ? { nextOccurrenceId: generateUUID() }
                                    : {}),
                                },
                                revision,
                              );
                              const destination =
                                saved &&
                                taskDestination(
                                  {
                                    ...task,
                                    due:
                                      fields.due === undefined
                                        ? task.due
                                        : fields.due,
                                    assigneeId:
                                      fields.assigneeId === undefined
                                        ? task.assigneeId
                                        : fields.assigneeId,
                                  },
                                  list.id,
                                  scope.all ? null : workspaceId,
                                  accountId,
                                  Date.now(),
                                  view.zoneOf,
                                );
                              if (destination) {
                                restoreRowFocus.current = '';
                                setChangeMessage({
                                  text: `Moved to ${destination.label}.`,
                                });
                              }
                              return saved;
                            },
                          }}
                        />
                      </Suspense>
                    );
                  }
                  return (
                    <TaskRowMotion
                      key={task.workspaceId + (completion?.id ?? task.id)}
                      phase={phase}
                    >
                      <TaskListRow
                        task={task}
                        completion={completion}
                        actions={actions}
                        list={list.id}
                        accountId={accountId}
                        assignee={directory
                          .get(task.workspaceId)
                          ?.find(
                            (member) => member.accountId === task.assigneeId,
                          )}
                        selected={
                          selected?.id === task.id &&
                          selected.workspaceId === task.workspaceId
                        }
                        canComplete={
                          scope.roles.get(task.workspaceId) !== 'viewer' &&
                          (!completion || latest.get(task.id) === completion.id)
                        }
                        checking={phase === 'checked' || leaving}
                        readOnly={taskReadOnly(task)}
                        now={(completion ? completion.due : task.due) ? now : 0}
                        zone={view.zoneOf(task)}
                        displayZone={view.zone}
                        overdueGroup={group === 'Overdue'}
                        workspace={
                          scope.all
                            ? scope.names.get(task.workspaceId)
                            : undefined
                        }
                        reportLink={setLinkMessage}
                      />
                    </TaskRowMotion>
                  );
                })}
              </Stack>
            );
          })}
        </Stack>
      )}
      {olderCompletions && (
        <Stack align={empty ? 'center' : 'start'} gap={0}>
          {olderCompletions}
        </Stack>
      )}
      {completedList && (
        <span role="status" className="sr-only">
          {olderMessage}
        </span>
      )}
      {history?.failed && (
        <Notice
          tone="problem"
          message="Older completions could not be read. Check the connection and try again."
        />
      )}
      {side.drawer ? (
        <Dialog
          open={!!selected}
          narrowSheet
          headerActions
          onClose={closeDetails}
          returnFocus={() =>
            (detailOpener.current ?? addButton.current)?.focus()
          }
          title="Task details"
          titleId="task-sheet-heading"
        >
          <Suspense
            fallback={
              <DialogBody>
                <LoadingState
                  shape="list"
                  rows={2}
                  label="Loading task details"
                />
              </DialogBody>
            }
          >
            {details}
          </Suspense>
        </Dialog>
      ) : (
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
      )}
    </Page>
  );
}
