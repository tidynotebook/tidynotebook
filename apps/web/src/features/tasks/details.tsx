import { taskMemberName } from '../../lib/task-member-name.ts';
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  type RefObject,
} from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  floatingTimeAt,
  generateUUID,
  type Task,
  type TaskCompletion,
  type TaskMember,
} from '@tidynotebook/core';
import type { UpdateTaskInput } from '@tidynotebook/api-client';
import { linkedTextParts } from '@tidynotebook/markdown';
import {
  Button,
  Inline,
  Inset,
  Stack,
  WorkspaceIcon,
  focusOutline,
  taskRowEndClassName,
} from '@tidynotebook/ui';
import { TaskFieldRow } from './task-choices.tsx';
import { dayLabel } from './date-labels.ts';
import { TaskRepeatChoice } from './repeat-fields.tsx';
import { TaskReminders } from './reminders.tsx';
import { sourceNote } from './note-source.ts';
import { TaskSource } from './source.tsx';
import { useReminderReach } from '../../pwa/channel-attention.ts';
import { SetupHint } from '../setup-hints/setup-hint.tsx';
import { reminderChannelsGuide } from '../setup-hints/reminder-channels-guide.ts';
import { useSession } from '../../app/session.ts';
import { writableRepeat } from './input.ts';
import { taskPath } from './task-path.ts';
import { taskPanelFieldId } from './task-panel-field.ts';
import { panelEscapeTarget } from './panel-escape.ts';
import {
  taskAfterCompletion,
  taskRowElement,
  type TaskCompletionContext,
} from '../../lib/task-completion-selection.ts';
import type { TaskRow } from './lists.ts';
import { useEmptyClickClose } from './details-dismiss.ts';
type Edit = Extract<UpdateTaskInput['command'], { kind: 'edit' }>['fields'];

const taskDetailsHeadingId = 'task-details-heading';

/** The heading of the docked panel. The sheet header names it on a phone. */
export function TaskDetailsHeading({ overlay }: { overlay: boolean }) {
  if (overlay) return null;
  return (
    <Inset as="h2" padX={4} padY={3} className="text-label text-strong">
      <span id={taskDetailsHeadingId}>Task details</span>
    </Inset>
  );
}

/** The side panel when no task is selected. */
export function TaskDetailsEmpty({ overlay }: { overlay: boolean }) {
  return (
    <Stack gap={0}>
      <TaskDetailsHeading overlay={overlay} />
      <Stack gap={2} pad={4} className="text-secondary text-muted">
        <Stack gap={1}>
          <p className="text-body text-strong">No task is selected</p>
          <p>
            Select a task to see its description, repeat rule, reminders and
            source link.
          </p>
        </Stack>
        <p>Cmd or Ctrl + Shift + \ shows or hides this panel.</p>
      </Stack>
    </Stack>
  );
}

/** The description as plain text, with its web and mail addresses as links. */
function TaskDescription({ text }: { text: string }) {
  const parts = useMemo(() => linkedTextParts(text), [text]);
  return (
    <p className="min-w-0 whitespace-pre-wrap wrap-anywhere text-secondary text-muted">
      {parts.map((part, index) => {
        if (part.href === null) return part.text;
        const page = /^https?:/i.test(part.href);
        return (
          <a
            key={index}
            href={part.href}
            target={page ? '_blank' : undefined}
            rel="noopener noreferrer"
            aria-label={page ? part.text + ', opens in a new tab' : undefined}
            className={`rounded-sm text-accent underline ${focusOutline}`}
          >
            {part.text}
          </a>
        );
      })}
    </p>
  );
}

/**
 * The full description of a task, and the fields that a person does not always
 * need. The row cuts the description to one line. The editor of the row keeps
 * the common fields and is the one place to change the description.
 */
export function TaskDetails({
  task,
  createdAt,
  displayZone,
  now,
  list,
  members,
  write,
  readOnly,
  zone,
  workspaceName,
  accountId,
  selection,
  checking,
  close,
  edit: openEditor,
  overlay,
}: {
  task: Task;
  createdAt: string | undefined;
  displayZone: string;
  now: number;
  list: string;
  members: readonly TaskMember[];
  write: (
    command: UpdateTaskInput['command'],
    revision?: number,
  ) => Promise<boolean>;
  readOnly: boolean;
  zone: string;
  workspaceName: string;
  accountId: string;
  checking: boolean;
  selection: {
    context: TaskCompletionContext;
    rows: readonly TaskRow[];
    knownCompletions: ReadonlyMap<string, TaskCompletion>;
    detailOpener: RefObject<HTMLElement | null>;
    addButton: RefObject<HTMLButtonElement | null>;
  };
  close: () => void;
  /** Opens the editor of the task. Only the sheet of a phone offers it. */
  edit: (() => void) | undefined;
  overlay: boolean;
}) {
  useEmptyClickClose(!overlay, close);
  const navigate = useNavigate();
  const location = useLocation();
  useLayoutEffect(() => {
    const { context, rows, knownCompletions, detailOpener, addButton } =
      selection;
    if (location.state?.focusTaskAfterCompletion === true) {
      const row = taskRowElement(task);
      if (row && detailOpener.current !== row) {
        detailOpener.current = row;
        if (document.activeElement === document.body) row.focus();
      }
    }
    const intent = context.intent;
    if (checking) return;
    if (!intent?.completionIds.some((id) => knownCompletions.has(id))) return;
    const next = taskAfterCompletion(
      intent.before,
      rows.map(({ task }) => task),
      intent.task,
    );
    if (next === undefined) {
      context.intent = null;
      return;
    }
    const active = document.activeElement;
    context.intent = null;
    detailOpener.current = (next && taskRowElement(next)) || addButton.current;
    if (active === document.body) detailOpener.current?.focus();
    if (next)
      void navigate(taskPath(next.workspaceId, list, next.id), {
        replace: true,
        state: {
          taskDetailsOpenedHere: location.state?.taskDetailsOpenedHere === true,
          focusTaskAfterCompletion: next.workspaceId !== task.workspaceId,
        },
      });
    else close();
  });
  const closeDetails = useEffectEvent(() => close());
  const taskKey = task.workspaceId + task.id;
  useEffect(() => {
    if (overlay) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target;
      const inPanel =
        target instanceof Element && target.closest('#frame-side') !== null;
      const step = panelEscapeTarget({
        inPanel,
        inPage:
          target === document.body ||
          (target instanceof Element && target.closest('main') !== null),
        editorOpen: document.getElementById('task-edit-title') !== null,
      });
      if (step === 'editor')
        document.getElementById('task-edit-title')?.focus();
      else if (step === 'row')
        document
          .querySelector<HTMLElement>(
            `[data-task-row="${CSS.escape(taskKey)}"]`,
          )
          ?.focus();
      else if (step === 'clear') closeDetails();
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [overlay, taskKey]);
  const { account } = useSession();
  const reachable = useReminderReach(accountId);
  const minutes = account?.preferences.tasks?.automaticReminderMinutes;
  const automaticMinutes =
    task.assigneeId === accountId
      ? minutes === undefined
        ? 0
        : minutes
      : null;
  const edit = (fields: Edit, revision?: number) =>
    write(
      {
        kind: 'edit',
        fields,
        ...(fields.due !== undefined
          ? { nextOccurrenceId: generateUUID() }
          : {}),
      },
      revision,
    );
  const done = task.state === 'completed';
  const completion = done
    ? Array.from(selection.knownCompletions.values()).find(
        (entry) =>
          entry.workspaceId === task.workspaceId &&
          entry.taskId === task.id &&
          entry.occurrenceId === task.occurrenceId,
      )
    : undefined;
  const stamp = Date.parse(createdAt ?? '');
  const created = Number.isFinite(stamp)
    ? floatingTimeAt(stamp, displayZone)
    : null;
  const addedToday = created?.date === floatingTimeAt(now, displayZone).date;
  const finished =
    completion &&
    floatingTimeAt(Date.parse(completion.completedAt), displayZone).date;
  const stateLabel = finished
    ? 'Completed ' +
      (finished === floatingTimeAt(now, displayZone).date
        ? 'today'
        : dayLabel(finished))
    : 'Completed';
  return (
    <Stack gap={0} className="overflow-x-clip">
      <TaskDetailsHeading overlay={overlay} />
      <Stack gap={3} padX={4} padY={3}>
        <Inline gap={3} align="start">
          <span className="min-w-0 flex-1 wrap-anywhere text-body text-strong">
            {task.title}
          </span>
          {openEditor && (
            <span className={taskRowEndClassName()}>
              <Button variant="link" textEdge="end" onClick={openEditor}>
                Edit
              </Button>
            </span>
          )}
        </Inline>
        {task.description && <TaskDescription text={task.description} />}
        <fieldset className="min-w-0" disabled={readOnly}>
          <legend className="sr-only">Fields of {task.title}</legend>
          <Stack gap={0}>
            <div id={taskPanelFieldId('repeat')}>
              <TaskFieldRow label="Repeat">
                <TaskRepeatChoice
                  date={task.due?.date ?? ''}
                  repeat={task.repeat ? writableRepeat(task.repeat) : null}
                  disabled={readOnly}
                  change={(date, repeat) =>
                    void edit(
                      task.due || !repeat
                        ? { repeat }
                        : { due: { date }, repeat },
                    )
                  }
                />
              </TaskFieldRow>
            </div>
            {!done && (
              <div id={taskPanelFieldId('reminders')}>
                <TaskReminders
                  task={task}
                  zone={zone}
                  automaticMinutes={automaticMinutes}
                  readOnly={readOnly}
                  write={async (command) => {
                    await write(command);
                  }}
                />
              </div>
            )}
            <div id={taskPanelFieldId('source')}>
              <TaskSource
                url={task.source?.url ?? null}
                note={sourceNote(task)}
                readOnly={readOnly}
                editRequest={0}
                save={(url) => edit({ source: { url } })}
                fallbackFocus={() =>
                  document
                    .getElementById(taskPanelFieldId('source'))
                    ?.querySelector<HTMLElement>('button, a')
                    ?.focus()
                }
              />
            </div>
          </Stack>
        </fieldset>
        {!done &&
          !readOnly &&
          reachable === false &&
          task.assigneeId === accountId &&
          task.reminders.length > 0 && (
            <SetupHint
              id="reminder-channel"
              message="No notification channel is on, so reminders cannot reach you."
              settings={{ page: 'notifications', label: 'Add a channel' }}
              docs={reminderChannelsGuide}
            />
          )}
        <Stack gap={1} className="text-secondary text-muted">
          <Inline gap={1} className="min-w-0">
            <WorkspaceIcon />
            <span className="truncate">{workspaceName}</span>
          </Inline>
          {done && <span role="status">{stateLabel}</span>}
          <span>
            Added by{' '}
            {task.createdBy === accountId
              ? 'you'
              : taskMemberName(
                  members.find((m) => m.accountId === task.createdBy)?.name ??
                    'a former member',
                )}
            {created &&
              ', ' +
                (addedToday ? 'today' : dayLabel(created.date)) +
                ' ' +
                created.time}
            .
          </span>
        </Stack>
      </Stack>
    </Stack>
  );
}
