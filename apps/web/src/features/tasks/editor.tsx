import { taskMemberName } from '../../lib/task-member-name.ts';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router';
import {
  floatingTimeAt,
  generateUUID,
  type Task,
  type TaskMember,
  type TaskParseContext,
  type TaskPart,
  type Priority,
} from '@notesapp/core';
import type {
  CreateTaskInput,
  TaskRepeat,
  TaskReminder,
  UpdateTaskInput,
} from '@notesapp/api-client';
import {
  Button,
  Card,
  Inline,
  Stack,
  WorkspaceIcon,
  Notice,
  Menu,
  inlineTextAreaClassName,
  LoadingState,
  controlStripClassName,
  horizontalScrollFadeClassName,
  observeHorizontalScrollEdges,
} from '@notesapp/ui';
import { ReminderButton } from './reminders.tsx';
import {
  AssigneeMemberRow,
  moveTaskChoiceFocus,
  TaskChoices,
} from './task-choices.tsx';
import { TaskRepeatChoice } from './repeat-fields.tsx';
import { useTaskDirectory } from './members.tsx';
import { TaskDeadline } from './deadline.tsx';
import { useTaskParser, localDateOrder } from './parser.ts';
import { TaskTitleField } from './title-field.tsx';
import { writableRepeat, type newTaskDestination } from './input.ts';
import { rollPastWeekday, taskEditFields, typedParts } from './inline-edit.ts';

export { editAnchor, keepEditedRow } from './edit-anchor.ts';

type EditFields = Extract<
  UpdateTaskInput['command'],
  { kind: 'edit' }
>['fields'];

/** The unsaved state of a row editor. */
export type RowDraft = {
  original: Task;
  line: string;
  description: string;
  date: string | null;
  time: string | null;
  assignee: string | null;
  priority: Priority | null;
  assigneeChoices: NonNullable<TaskParseContext['assigneeChoices']>;
  repeat: TaskRepeat | null | undefined;
};

/** The task that the editor changes in place of a new task. */
type ExistingTask = {
  task: Task;
  zone: string;
  update: (fields: EditFields, revision: number) => Promise<boolean>;
  draft?: {
    read: () => RowDraft | undefined;
    write: (draft: RowDraft) => void;
  };
};

function TaskEditor({
  accountId,
  deviceId,
  self,
  zone,
  initialDate,
  initialTitle,
  workspaceId,
  workspaces,
  created,
  save,
  close,
  existing,
}: {
  accountId: string;
  deviceId: string;
  self: TaskMember;
  zone: string;
  initialDate: string;
  initialTitle: string;
  workspaceId: string;
  workspaces: readonly { id: string; name: string }[];
  created: () => void;
  save: (workspace: string, body: CreateTaskInput) => Promise<void>;
  close: (restoreFocus: boolean) => void;
  existing?: ExistingTask | undefined;
}) {
  // The task as the edit started. Save sends only the fields that the person
  // changed from it, so a change from another device is not overwritten.
  const [kept] = useState(() => existing?.draft?.read());
  const [original] = useState(kept?.original ?? existing?.task);
  const [line, setLine] = useState(
      kept?.line ?? original?.title ?? initialTitle,
    ),
    [description, setDescription] = useState(
      kept?.description ?? original?.description ?? '',
    );
  const [date, setDate] = useState<string | null>(kept?.date ?? null),
    [time, setTime] = useState<string | null>(kept?.time ?? null),
    [assignee, setAssignee] = useState<string | null>(kept?.assignee ?? null),
    [priority, setPriority] = useState<Priority | null>(kept?.priority ?? null);
  const [assigneeChoices, setAssigneeChoices] = useState<
    NonNullable<TaskParseContext['assigneeChoices']>
  >(kept?.assigneeChoices ?? []);
  const [hideChoices, setHideChoices] = useState(false);
  const choiceList = useRef<HTMLDivElement>(null);
  const titleField = useRef<HTMLTextAreaElement>(null);
  const [instant] = useState(Date.now),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState('');
  const { parser, failed: parserFailed } = useTaskParser();
  const [manualRepeat, setRepeat] = useState<TaskRepeat | null | undefined>(
    kept?.repeat,
  );
  const writeDraft = existing?.draft?.write;
  // A change typed while a save runs keeps the editor open after the save.
  const draftNow = useRef('');
  draftNow.current = JSON.stringify([
    line,
    description,
    date,
    time,
    assignee,
    priority,
    manualRepeat,
  ]);
  useEffect(() => {
    if (!writeDraft || !original) return;
    writeDraft({
      original,
      line,
      description,
      date,
      time,
      assignee,
      priority,
      assigneeChoices,
      repeat: manualRepeat,
    });
  }, [
    writeDraft,
    original,
    line,
    description,
    date,
    time,
    assignee,
    priority,
    assigneeChoices,
    manualRepeat,
  ]);
  const [occurrenceId] = useState(generateUUID);
  const [reminders, setReminders] = useState<TaskReminder[]>([]);
  const [workspace, setWorkspace] = useState(
    original?.workspaceId ?? workspaceId,
  );
  const [revision] = useState(original?.revision ?? 0);
  const directory = useTaskDirectory();
  const members = directory.get(workspace);
  const people = members?.length ? members : [self];
  const pressInsideEditor = useRef(false);
  const finishOutside = useRef<() => void>(() => close(false));
  useEffect(() => {
    if (!existing && (line || description)) return;
    function startPress() {
      pressInsideEditor.current = false;
    }
    function outside(event: MouseEvent) {
      if (
        event.detail !== 0 &&
        !pressInsideEditor.current &&
        !(
          event.target instanceof Element &&
          event.target.closest(
            existing
              ? '#task-add-notice'
              : '[aria-controls="task-line"], #task-add-notice',
          )
        )
      )
        finishOutside.current();
    }
    // By click capture the target is fixed, and the form can close before a row navigates.
    document.addEventListener('pointerdown', startPress, true);
    document.addEventListener('click', outside, true);
    return () => {
      document.removeEventListener('pointerdown', startPress, true);
      document.removeEventListener('click', outside, true);
    };
  }, [existing, line, description, close]);
  const order = localDateOrder(instant);
  const selectedZone =
    assignee === null
      ? (existing?.zone ?? zone)
      : (people.find((member) => member.accountId === assignee)?.timeZone ??
        zone);
  const parseContext: TaskParseContext = {
    instant,
    timeZone: selectedZone,
    dateOrder: order,
    assigneeChoices,
    members:
      assignee === null
        ? people
        : people.map((member) => ({ ...member, timeZone: selectedZone })),
  };
  const parsed = !parser
    ? undefined
    : original
      ? typedParts(
          (text, literal) =>
            parser.parseTaskInput(text, { ...parseContext, literal }),
          line,
          original.title,
        )
      : parser.parseTaskInput(line, parseContext);
  const ambiguous = parsed?.issues.find(
    (issue) => issue.reason === 'ambiguous_member',
  );
  const canAdd = !!parsed?.title.trim() && !ambiguous && !busy;
  const parts = parsed?.parts ?? [];
  const relative = parts.find((part) => part.kind === 'relativeTime'),
    repeat = parts.find((part) => part.kind === 'repeat');
  const word = (kind: 'date' | 'time' | 'assignee') =>
    parts.flatMap((part) => (part.kind === kind ? [part.value] : []))[0];
  const [datePart] = parts.flatMap((part) =>
    part.kind === 'date' ? [part] : [],
  );
  const inheritedTime =
    time === null && !relative && word('time') === undefined
      ? original?.due?.time
      : undefined;
  // A typed assignee reads the line in their time zone.
  const lineZone =
    people.find((member) => member.accountId === (assignee ?? word('assignee')))
      ?.timeZone ?? selectedZone;
  const rolledDay =
    datePart && inheritedTime
      ? rollPastWeekday(
          line.slice(datePart.start, datePart.end),
          datePart.value,
          inheritedTime,
          floatingTimeAt(instant, lineZone),
        )
      : undefined;
  const parsedDay =
    relative?.value.date ??
    rolledDay ??
    datePart?.value ??
    repeat?.value.anchor;
  const timed =
    time ?? relative?.value.time ?? word('time') ?? original?.due?.time ?? '';
  const day =
    date ??
    parsedDay ??
    ((original ? (original.due?.date ?? '') : initialDate) ||
      (timed ? floatingTimeAt(instant, lineZone).date : ''));
  const repeatRule =
    manualRepeat === undefined
      ? repeat
        ? writableRepeat(
            // A deadline that moved on a week takes the rule with it.
            rolledDay && repeat.value.anchor === datePart?.value
              ? { ...repeat.value, anchor: rolledDay }
              : repeat.value,
          )
        : original?.repeat
          ? writableRepeat(original.repeat)
          : null
      : manualRepeat;
  const level =
    priority ??
    parts.find((part) => part.kind === 'priority')?.value ??
    original?.priority ??
    4;
  const person =
    assignee ??
    word('assignee') ??
    (original ? (original.assigneeId ?? '') : accountId);
  const name = (id: string) =>
    taskMemberName(people.find((m) => m.accountId === id)?.name ?? 'You');
  const due = day ? { date: day, ...(timed ? { time: timed } : {}) } : null;
  const dueZone =
    existing && assignee === null && word('assignee') === undefined
      ? existing.zone
      : (people.find((member) => member.accountId === person)?.timeZone ??
        zone);
  const workspaceName =
    workspaces.find((item) => item.id === workspace)?.name ?? 'Workspace';
  function changeTitle(value: string) {
    setHideChoices(false);
    if (assigneeChoices.length)
      setAssigneeChoices(
        assigneeChoices.flatMap((choice) => {
          if (value.slice(0, choice.end) === line.slice(0, choice.end))
            return [choice];
          const offset = value.length - line.length;
          const start = choice.start + offset;
          return start >= 0 && value.slice(start) === line.slice(choice.start)
            ? [{ ...choice, start, end: choice.end + offset }]
            : [];
        }),
      );
    setLine(value);
  }
  function remove(matches: readonly TaskPart[]) {
    for (const { kind } of matches) {
      if (kind === 'priority') setPriority(null);
      if (kind === 'assignee') setAssignee(null);
      if (kind === 'repeat') setRepeat(undefined);
      if (kind === 'time' || kind === 'relativeTime') setTime(null);
      if (kind === 'date' || kind === 'relativeTime' || kind === 'repeat')
        setDate(null);
    }
  }
  async function add() {
    if (!parsed || !canAdd) return;
    setFailure('');
    if (existing) return saveChanges(existing, parsed.title, true);
    setBusy(true);
    try {
      const body: CreateTaskInput = {
        id: generateUUID(),
        deviceId,
        mutationId: generateUUID(),
        occurrenceId,
        reminders,
        position: generateUUID(),
        title: parsed.title,
        description,
        priority: level,
        assigneeId: person || null,
        due,
        repeat: repeatRule,
      };
      if ((timed || repeatRule) && !day) {
        setFailure('Set a deadline date.');
        return;
      }
      if (!timed && reminders.some((r) => r.kind === 'relative')) {
        setFailure('Set a deadline time for this reminder.');
        return;
      }
      await save(workspace, body);
      created();
    } catch {
      setFailure('The task could not be saved on this device. Try again.');
    } finally {
      setBusy(false);
    }
  }
  async function saveChanges(
    { task, update }: ExistingTask,
    title: string,
    restoreFocus: boolean,
  ) {
    if ((timed || repeatRule) && !day) {
      setFailure('Set a deadline date.');
      return;
    }
    if (!timed && task.reminders.some((r) => r.kind !== 'absolute')) {
      setFailure('Set a deadline time for this reminder.');
      return;
    }
    const base = original ?? task;
    const fields = taskEditFields(base, {
      // An untouched title is sent as saved, so a property edit leaves it.
      title: line === base.title ? base.title : title,
      description,
      due,
      priority: level,
      assigneeId: person || null,
      repeat: repeatRule,
    });
    if (!fields) {
      close(restoreFocus);
      return;
    }
    setBusy(true);
    try {
      const sent = draftNow.current;
      if (await update(fields, revision)) {
        if (draftNow.current === sent) close(restoreFocus);
      } else
        setFailure('The task could not be saved on this device. Try again.');
    } finally {
      setBusy(false);
    }
  }
  finishOutside.current = () => {
    if (!existing) close(false);
    else if (!busy && parsed && canAdd) {
      setFailure('');
      void saveChanges(existing, parsed.title, false);
    }
  };
  const editor = useRef<HTMLFormElement>(null);
  const placedCaret = useRef(false);
  useEffect(() => {
    const field = titleField.current;
    if (!existing || placedCaret.current || !field) return;
    placedCaret.current = true;
    field.setSelectionRange(field.value.length, field.value.length);
  });
  useEffect(() => {
    const root = editor.current;
    if (!root) return;
    // Some virtual keyboards submit a line break without an Enter key event.
    function beforeInput(event: InputEvent) {
      if (
        event.inputType === 'insertLineBreak' &&
        event.target instanceof HTMLTextAreaElement &&
        !event.isComposing &&
        event.cancelable
      ) {
        event.preventDefault();
        void add();
      }
    }
    root.addEventListener('beforeinput', beforeInput);
    return () => root.removeEventListener('beforeinput', beforeInput);
  });
  if (!parser && !parserFailed)
    return <LoadingState shape="list" rows={1} label="Loading task editor" />;
  return (
    <Card
      as="form"
      id={existing ? undefined : 'task-line'}
      aria-label={existing ? 'Edit task' : 'New task'}
      ref={editor}
      className="data-text-focus:outline-offset-0 data-text-focus:outline-edge-line md:flex-row md:flex-wrap"
      onFocus={(event) => {
        const form = event.currentTarget;
        if (
          event.target instanceof HTMLTextAreaElement &&
          form.contains(event.target)
        )
          form.setAttribute('data-text-focus', '');
      }}
      onBlur={(event) => {
        if (event.target instanceof HTMLTextAreaElement)
          event.currentTarget.removeAttribute('data-text-focus');
      }}
      onSubmit={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        void add();
      }}
      onPointerDownCapture={() => {
        pressInsideEditor.current = true;
      }}
      onKeyDown={(event) => {
        if (
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          !(event.target instanceof Node) ||
          !event.currentTarget.contains(event.target)
        )
          return;
        const list = choiceList.current;
        if (
          ambiguous &&
          (event.target === titleField.current || list?.contains(event.target))
        ) {
          if (event.key === 'Escape' && !hideChoices) {
            event.preventDefault();
            event.stopPropagation();
            setHideChoices(true);
            titleField.current?.focus();
            return;
          }
          if (hideChoices && event.key === 'Enter') {
            event.preventDefault();
            setHideChoices(false);
            return;
          }
          if (list) moveTaskChoiceFocus(event, list);
          if (event.defaultPrevented) return;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          if (!busy) close(true);
        }
        if (
          event.key === 'Enter' &&
          event.target instanceof HTMLTextAreaElement
        ) {
          event.preventDefault();
          if (!event.repeat) void add();
        }
      }}
    >
      <Stack gap={0.5} padX={3} padY={1} className="min-w-0 md:basis-full">
        <TaskTitleField
          id={existing ? 'task-edit-title' : 'task-title'}
          field={titleField}
          line={line}
          parts={parts}
          change={changeTitle}
          remove={remove}
          memberName={name}
        />
        <textarea
          rows={1}
          aria-label="Description"
          placeholder="Description"
          enterKeyHint="done"
          value={description}
          className={inlineTextAreaClassName('description')}
          onChange={(event) => setDescription(event.currentTarget.value)}
        />
        {ambiguous && !hideChoices && (
          <Stack gap={1}>
            <span role="status">Choose a member</span>
            <Stack
              ref={choiceList}
              role="menu"
              data-assignee-choices=""
              aria-label="Choose a member"
              gap={0}
            >
              {people
                .filter((member) =>
                  ambiguous.accounts.includes(member.accountId),
                )
                .map((member) => (
                  <AssigneeMemberRow
                    key={member.accountId}
                    member={member}
                    accountId={accountId}
                    selected={false}
                    choose={(id) => {
                      setAssignee(null);
                      setAssigneeChoices((choices) => [
                        ...choices.filter(
                          (choice) => choice.start !== ambiguous.start,
                        ),
                        {
                          start: ambiguous.start,
                          end: ambiguous.end,
                          accountId: id,
                        },
                      ]);
                      titleField.current?.focus();
                    }}
                  />
                ))}
            </Stack>
          </Stack>
        )}
        {parsed?.issues
          .filter((issue) => issue.reason !== 'ambiguous_member')
          .map((issue) => (
            <p key={issue.start} className="text-secondary text-muted">
              {issue.reason === 'invalid_repeat'
                ? 'The repeat rule has no deadline in this period.'
                : 'One part conflicts with another part.'}
            </p>
          ))}
        {parserFailed && (
          <Notice
            tone="problem"
            message="Task input could not load. Open the editor again."
          />
        )}
        {failure && <Notice tone="problem" message={failure} />}
      </Stack>
      <div
        className={`min-w-0 md:flex md:grow md:items-center ${horizontalScrollFadeClassName('raised-card')}`}
      >
        <Inline
          ref={observeHorizontalScrollEdges}
          role="group"
          aria-label="Task options"
          gap={1}
          padX={2}
          className={`${controlStripClassName()} min-w-0 max-md:overscroll-x-contain max-md:scroll-px-2 max-md:*:shrink-0 md:flex-wrap md:overflow-visible`}
        >
          <TaskDeadline
            due={due}
            needsTime={(existing?.task.reminders ?? reminders).some(
              (r) => r.kind !== 'absolute',
            )}
            repeat={repeatRule}
            zone={dueZone}
            displayZone={zone}
            now={instant}
            change={({ due, repeat }) => {
              setDate(due?.date ?? '');
              setTime(due?.time ?? '');
              setRepeat(repeat);
            }}
          />
          <TaskRepeatChoice
            inLine
            date={day}
            repeat={repeatRule}
            change={(first, rule) => {
              if (!day) setDate(first);
              setRepeat(rule);
            }}
          />
          <TaskChoices
            priority={level}
            assignee={person}
            members={people}
            accountId={accountId}
            setPriority={setPriority}
            setAssignee={setAssignee}
          >
            {!existing && (
              <ReminderButton
                draft={{
                  reminders,
                  remove: (id) =>
                    setReminders((values) => values.filter((r) => r.id !== id)),
                }}
                due={due}
                zone={dueZone}
                occurrenceId={occurrenceId}
                save={async (reminder) =>
                  setReminders((values) => [...values, reminder])
                }
              />
            )}
          </TaskChoices>
          {!existing && workspaces.length > 0 && (
            <Menu
              trigger="property"
              label={'Workspace, ' + workspaceName}
              icon={<WorkspaceIcon />}
              items={workspaces.map(({ id, name }) => ({
                id,
                label: name,
                selected: workspace === id,
                onSelect: () => {
                  setWorkspace(id);
                  setAssignee(null);
                  setAssigneeChoices([]);
                  setHideChoices(false);
                },
              }))}
            >
              {workspaceName}
            </Menu>
          )}
        </Inline>
      </div>
      <Inline
        gap={2}
        pad={2}
        justify="end"
        className="bg-card-raised max-md:sticky max-md:bottom-0 max-md:z-10 rounded-b-xl md:grow"
      >
        <Button variant="ghost" disabled={busy} onClick={() => close(true)}>
          Cancel
        </Button>
        <Button type="submit" disabled={!canAdd}>
          {existing ? 'Save' : 'Add task'}
        </Button>
      </Inline>
    </Card>
  );
}

export function TaskComposer({
  editorKey,
  addedTo,
  ...props
}: ComponentProps<typeof TaskEditor> & {
  editorKey: number;
  addedTo: ReturnType<typeof newTaskDestination>;
}) {
  return (
    <Stack gap={{ fine: 2, coarse: 1 }}>
      <TaskEditor key={editorKey} {...props} />
      <div
        id="task-add-notice"
        role="status"
        aria-live="polite"
        className="text-secondary text-muted"
      >
        {addedTo && (
          <span key={addedTo.taskId}>
            Added to{' '}
            <Link
              className="inline-flex items-center coarse:h-touch-target coarse:min-w-touch-target text-accent underline"
              to={addedTo.path}
            >
              {addedTo.label}
            </Link>
            {addedTo.deadline && ', ' + addedTo.deadline}
          </span>
        )}
      </div>
    </Stack>
  );
}

/** The editor of one task row, with the same input rules as a new task. */
export function TaskInlineEditor({
  task,
  taskZone,
  drafts,
  write,
  destinationOf,
  moved,
  close,
  ...props
}: Omit<
  ComponentProps<typeof TaskEditor>,
  | 'initialDate'
  | 'initialTitle'
  | 'workspaces'
  | 'created'
  | 'save'
  | 'existing'
  | 'close'
> & {
  close: () => void;
  task: Task;
  /** The time zone of the task in the list: its assignee's, or its creator's. */
  taskZone: string;
  /**
   * Keeps the draft outside the editor, so a sync change that moves the row
   * to another group and mounts a new editor keeps it.
   */
  drafts: { current: { key: string; draft: RowDraft } | null };
  write: (
    command: UpdateTaskInput['command'],
    revision: number,
  ) => Promise<boolean>;
  /** The list that a saved task moves to, when it leaves this one. */
  destinationOf: (task: Task) => { label: string } | null | undefined;
  moved: (label: string) => void;
}) {
  const key = task.workspaceId + task.id;
  const left = useRef(false);
  return (
    <TaskEditor
      {...props}
      close={(restoreFocus) => {
        drafts.current = null;
        // The row must be back in the list before it can take the focus.
        flushSync(close);
        if (!restoreFocus) return;
        // A task that left the list gives the focus to the page heading.
        const target =
          (!left.current &&
            document.querySelector<HTMLElement>(
              `[data-task-row="${CSS.escape(key)}"] [data-task-list-row]`,
            )) ||
          document.querySelector<HTMLElement>('main h1');
        if (target?.tagName === 'H1') target.tabIndex = -1;
        target?.focus();
      }}
      existing={{
        task,
        zone: taskZone,
        draft: {
          read: () =>
            drafts.current?.key === key ? drafts.current.draft : undefined,
          write: (draft) => {
            drafts.current = { key, draft };
          },
        },
        update: async (fields, revision) => {
          const saved = await write(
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
            destinationOf({
              ...task,
              due: fields.due === undefined ? task.due : fields.due,
              assigneeId:
                fields.assigneeId === undefined
                  ? task.assigneeId
                  : fields.assigneeId,
            });
          if (destination) {
            left.current = true;
            moved(destination.label);
          }
          return saved;
        },
      }}
      initialDate=""
      initialTitle=""
      workspaces={[]}
      created={() => undefined}
      save={async () => undefined}
    />
  );
}
