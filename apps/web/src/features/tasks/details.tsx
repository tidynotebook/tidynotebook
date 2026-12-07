import { taskMemberName } from '../../lib/task-member-name.ts';
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  floatingTimeAt,
  generateUUID,
  type Task,
  type TaskCompletion,
  type TaskMember,
} from '@notesapp/core';
import type { UpdateTaskInput } from '@notesapp/api-client';
import {
  Button,
  DialogHeaderAction,
  DialogBody,
  DialogFooter,
  Notice,
  Inline,
  Stack,
  WorkspaceIcon,
  CloseIcon,
  IconButton,
} from '@notesapp/ui';
import { TaskChoices, TaskFieldRow } from './task-choices.tsx';
import { TaskCheck } from './task-facts.tsx';
import { dayLabel } from './date-labels.ts';
import { TaskRepeatChoice } from './repeat-fields.tsx';
import { TaskReminders } from './reminders.tsx';
import { TaskSource } from './source.tsx';
import { sourceAddress } from './source-link.ts';
import { useReminderReach } from '../../pwa/channel-attention.ts';
import {
  SetupHint,
  reminderChannelsGuide,
} from '../setup-hints/setup-hint.tsx';
import { useSession } from '../../app.tsx';
import { TaskDetailText } from './detail-text.tsx';
import { TaskDeadline } from './deadline.tsx';
import { writableRepeat } from './input.ts';
import { TaskActionMenu, taskPath } from './action-menu.tsx';
import {
  taskAfterCompletion,
  taskRowButton,
  type TaskCompletionContext,
} from '../../lib/task-completion-selection.ts';
import type { TaskRow } from './lists.ts';
import { useEmptyClickClose } from './details-dismiss.ts';
type Edit = Extract<UpdateTaskInput['command'], { kind: 'edit' }>['fields'];

export function TaskDetails({
  task,
  createdAt,
  displayZone,
  now,
  list,
  members,
  write,
  trash,
  readOnly,
  zone,
  workspaceName,
  accountId,
  selection,
  checking,
  complete,
  copy,
  phone,
  close,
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
  trash: () => void;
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
  complete: (completion?: TaskCompletion) => Promise<void>;
  copy: () => void;
  phone: boolean;
  close: () => void;
  overlay: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEmptyClickClose(!phone && !overlay, close);
  const textWrites = useRef(new Map<string, Promise<boolean>>());
  const [, refreshText] = useState(0);
  const navigate = useNavigate();
  const location = useLocation();
  function blurText() {
    const active = document.activeElement;
    if (
      active instanceof HTMLTextAreaElement &&
      panel.current?.contains(active)
    )
      active.blur();
  }
  useLayoutEffect(() => {
    const { context } = selection;
    context.flush = async () => {
      blurText();
      const saved = await Promise.all(textWrites.current.values());
      return saved.every(Boolean);
    };
    return () => {
      context.flush = null;
    };
  });
  useLayoutEffect(() => {
    const { context, rows, knownCompletions, detailOpener, addButton } =
      selection;
    if (!phone && location.state?.focusTaskAfterCompletion === true) {
      const button = taskRowButton(task);
      if (button && detailOpener.current !== button) {
        detailOpener.current = button;
        if (document.activeElement === document.body) button.focus();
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
    blurText();
    if (textWrites.current.size) return;
    context.intent = null;
    detailOpener.current = (next && taskRowButton(next)) || addButton.current;
    if (!phone && (active === document.body || panel.current?.contains(active)))
      detailOpener.current?.focus();
    if (next && !phone)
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
  useEffect(() => {
    if (phone || overlay) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target;
      if (
        target === document.body ||
        (target instanceof Element && target.closest('main, #frame-side'))
      )
        closeDetails();
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [phone, overlay]);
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
  function saveText(
    field: 'title' | 'description',
    fields: Edit | undefined,
    revision: number,
  ) {
    if (!fields) {
      if (textWrites.current.delete(field)) refreshText((value) => value + 1);
      return Promise.resolve(true);
    }
    const saving = edit(fields, revision).then((saved) => {
      if (saved && textWrites.current.get(field) === saving) {
        textWrites.current.delete(field);
        refreshText((value) => value + 1);
      }
      return saved;
    });
    textWrites.current.set(field, saving);
    return saving;
  }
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
  const [linkMessage, setLinkMessage] = useState('');
  const [sourceEdit, requestSourceEdit] = useState(0);
  const actionsBox = useRef<HTMLSpanElement>(null);
  const actions = (
    <span ref={actionsBox} className="contents">
      <TaskActionMenu
        task={task}
        list={list}
        readOnly={readOnly}
        copy={copy}
        trash={trash}
        sourceAction={
          sourceAddress(task.source?.url)
            ? undefined
            : {
                label: task.source?.url
                  ? 'Edit source link'
                  : 'Add source link',
                run: () => requestSourceEdit((count) => count + 1),
              }
        }
        reportLink={setLinkMessage}
      />
    </span>
  );
  const completionAction = !readOnly && (!done || completion) && (
    <Button full onClick={() => void complete(completion)}>
      {done || checking ? 'Reopen' : 'Complete'}
    </Button>
  );
  const content = (
    <Stack
      ref={panel}
      gap={3}
      padX={phone ? 0 : 4}
      padY={phone ? 0 : 3}
      className="overflow-x-clip"
    >
      {!phone && (
        <Inline gap={2} justify="between">
          <Inline gap={1} className="min-w-0 text-secondary text-muted">
            <WorkspaceIcon />
            <span className="truncate">{workspaceName}</span>
          </Inline>
          <Inline gap={1}>
            {actions}
            {!overlay && (
              <IconButton
                glyph={<CloseIcon />}
                label="Close task details"
                onClick={close}
              />
            )}
          </Inline>
        </Inline>
      )}
      {phone && <DialogHeaderAction>{actions}</DialogHeaderAction>}
      {linkMessage && <Notice message={linkMessage} />}
      <Stack gap={1}>
        <Inline gap={3} align="start">
          {(!phone || done || checking) && (
            <TaskCheck
              task={task}
              completed={done}
              checking={checking}
              disabled={readOnly || (done && !completion)}
              change={() => void complete(completion)}
            />
          )}
          <TaskDetailText
            field="title"
            value={task.title}
            revision={task.revision}
            readOnly={readOnly}
            save={(fields, revision) => saveText('title', fields, revision)}
          />
        </Inline>
        {done && (
          <span role="status" className="text-secondary text-muted">
            {stateLabel}
          </span>
        )}
        <TaskDetailText
          field="description"
          value={task.description}
          revision={task.revision}
          readOnly={readOnly}
          save={(fields, revision) => saveText('description', fields, revision)}
        />
      </Stack>
      <fieldset className="min-w-0" disabled={readOnly}>
        <Stack gap={0}>
          <TaskFieldRow label="Deadline">
            <TaskDeadline
              row
              due={task.due}
              repeat={task.repeat ? writableRepeat(task.repeat) : null}
              disabled={readOnly}
              zone={zone}
              displayZone={displayZone}
              now={now}
              needsTime={task.reminders.some((r) => r.kind !== 'absolute')}
              change={({ due, repeat }) => void edit({ due, repeat })}
            />
          </TaskFieldRow>
          <TaskFieldRow label="Repeat">
            <TaskRepeatChoice
              date={task.due?.date ?? ''}
              repeat={task.repeat ? writableRepeat(task.repeat) : null}
              disabled={readOnly}
              change={(date, repeat) =>
                void edit(
                  task.due || !repeat ? { repeat } : { due: { date }, repeat },
                )
              }
            />
          </TaskFieldRow>
          <TaskChoices
            priority={task.priority}
            assignee={task.assigneeId}
            members={members}
            accountId={accountId}
            row
            setPriority={(priority) => void edit({ priority })}
            setAssignee={(value) => void edit({ assigneeId: value || null })}
          />
          {!done && (
            <TaskReminders
              task={task}
              zone={zone}
              automaticMinutes={automaticMinutes}
              readOnly={readOnly}
              write={async (command) => {
                await write(command);
              }}
            />
          )}
          <TaskSource
            url={task.source?.url ?? null}
            readOnly={readOnly}
            editRequest={sourceEdit}
            save={(url) => edit({ source: { url } })}
            fallbackFocus={() =>
              actionsBox.current?.querySelector('button')?.focus()
            }
          />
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
      <span className="text-secondary text-muted">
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
      {!phone && done && completionAction}
    </Stack>
  );
  return phone ? (
    <>
      <DialogBody>{content}</DialogBody>
      {completionAction && <DialogFooter>{completionAction}</DialogFooter>}
    </>
  ) : (
    content
  );
}
