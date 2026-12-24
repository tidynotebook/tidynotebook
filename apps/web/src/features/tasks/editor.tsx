import { taskMemberName } from '../../lib/task-member-name.ts';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router';
import {
  floatingTimeAt,
  generateUUID,
  type InputRange,
  type Task,
  type TaskMember,
  type TaskParseContext,
  type TaskPart,
  type Priority,
} from '@tidynotebook/core';
import type {
  CreateTaskInput,
  TaskRepeat,
  UpdateTaskInput,
} from '@tidynotebook/api-client';
import {
  Button,
  Card,
  Inline,
  Stack,
  WorkspaceIcon,
  Notice,
  Menu,
  inlineTextAreaClassName,
  taskRowEditClassNames,
  LoadingState,
  controlStripClassName,
  horizontalScrollFadeClassName,
  observeHorizontalScrollEdges,
  PanelLeftIcon,
} from '@tidynotebook/ui';
import { TaskCheck, TaskPanelMarks } from './task-facts.tsx';
import { type TaskPanelField } from './task-panel-field.ts';
import { AssigneeMemberRow, TaskChoices } from './task-choices.tsx';
import { moveTaskChoiceFocus } from './task-choice-focus.ts';
import { useTaskDirectory } from './task-directory.ts';
import { TaskDeadline } from './deadline.tsx';
import { useTaskParser, localDateOrder } from './parser.ts';
import { taskTextFieldClassName } from './title-field-classes.ts';
import { TaskTitleField } from './title-field.tsx';
import { writableRepeat, type newTaskDestination } from './input.ts';
import {
  editsChangedField,
  keptRanges,
  rollPastWeekday,
  taskEditFields,
  typedParts,
} from './inline-edit.ts';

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
  plain: readonly InputRange[];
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
  /** Closes the editor and completes the task. */
  complete: () => void;
  /** Shows a field of the task, or the whole side panel, to the person. */
  openPanel?:
    | ((field: TaskPanelField | undefined, opener: HTMLElement) => void)
    | undefined;
  /** Whether the editor offers More details: the panel is hidden or a sheet. */
  moreDetails?: boolean;
  /** Whether the title takes the focus, so a touch opens no keyboard. */
  focusTitle?: boolean;
  /** False once another task, or no task, is selected. */
  selected?: boolean;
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
  // The task that the draft started from. Save sends only the fields that the
  // person changed from it, with its revision, so the server refuses a field
  // that another device changed after it.
  const [kept] = useState(() => existing?.draft?.read());
  const [original, setOriginal] = useState(kept?.original ?? existing?.task);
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
  // Words that look like a date or a repeat and that the person keeps as text.
  const [plain, setPlain] = useState<readonly InputRange[]>(kept?.plain ?? []);
  const [hideChoices, setHideChoices] = useState(false);
  const choiceList = useRef<HTMLDivElement>(null);
  const titleField = useRef<HTMLTextAreaElement>(null);
  // The options keep the order of the facts in the row, which has no mark for
  // P4. The order stays the same until the editor closes.
  const [priorityFirst] = useState(
    existing !== undefined && existing.task.priority !== 4,
  );
  const [instant] = useState(Date.now),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState('');
  const { parser, failed: parserFailed } = useTaskParser();
  const [manualRepeat, setRepeat] = useState<TaskRepeat | null | undefined>(
    kept?.repeat,
  );
  const writeDraft = existing?.draft?.write;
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
      plain,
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
    plain,
    manualRepeat,
  ]);
  const [occurrenceId] = useState(generateUUID);
  const [workspace, setWorkspace] = useState(
    original?.workspaceId ?? workspaceId,
  );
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
              ? // The side panel shows more fields of the same task, so work
                // there, in its pickers or on its sheet scrim keeps the editor.
                '#task-add-notice, #frame-side, [data-frame-side-scrim], [role="dialog"]'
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
            parser.parseTaskInput(text, {
              ...parseContext,
              literal: text === line ? [...plain, ...literal] : literal,
            }),
          line,
          original.title,
        )
      : parser.parseTaskInput(line, { ...parseContext, literal: plain });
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
      setAssigneeChoices(keptRanges(assigneeChoices, line, value));
    if (plain.length) setPlain(keptRanges(plain, line, value));
    setLine(value);
  }
  function keepAsText(range: InputRange, matches: readonly TaskPart[]) {
    setPlain([...plain, { start: range.start, end: range.end }]);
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
    if (existing) {
      if (await saveEdit(existing)) close(true);
      return;
    }
    setBusy(true);
    try {
      const body: CreateTaskInput = {
        id: generateUUID(),
        deviceId,
        mutationId: generateUUID(),
        occurrenceId,
        reminders: [],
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
      await save(workspace, body);
      created();
    } catch {
      setFailure('The task could not be saved on this device. Try again.');
    } finally {
      setBusy(false);
    }
  }
  const liveTask = existing?.task;
  const edited =
    original && parsed
      ? taskEditFields(original, {
          // An untouched title is sent as saved, so a property edit leaves it.
          // An empty title keeps the saved one.
          title:
            line === original.title || !parsed.title.trim()
              ? original.title
              : parsed.title,
          description,
          due,
          priority: level,
          assigneeId: person || null,
          repeat: repeatRule,
        })
      : undefined;
  // The editor closes after a save, so it takes no more input during one.
  const saving = !!existing && busy;
  const unsaved = edited !== undefined || (!!existing && !!ambiguous);
  useEffect(() => {
    if (!liveTask || !original || liveTask.revision <= original.revision)
      return;
    const draftFields = {
      ...edited,
      ...(line === original.title ? {} : { title: line }),
    };
    if (editsChangedField(draftFields, original, liveTask)) return;
    setOriginal(liveTask);
    if (line === original.title) setLine(liveTask.title);
    if (description === original.description)
      setDescription(liveTask.description);
  });
  /** Writes the draft to the store as one edit. False keeps the editor open. */
  async function saveEdit({ task, update }: ExistingTask) {
    if (busy || !parsed || ambiguous) return false;
    setFailure('');
    if ((timed || repeatRule) && !day) {
      setFailure('Set a deadline date.');
      return false;
    }
    if (!timed && task.reminders.some((r) => r.kind !== 'absolute')) {
      setFailure('Set a deadline time for this reminder.');
      return false;
    }
    if (!edited || !original) return true;
    setBusy(true);
    try {
      if (await update(edited, original.revision)) return true;
      setFailure('The task could not be saved on this device. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function complete() {
    if (existing && (await saveEdit(existing))) existing.complete();
  }
  finishOutside.current = () => {
    if (!existing || (!unsaved && !busy)) close(false);
  };
  // A selection that moves away, such as Back in the browser, acts on the
  // editor the same way as a press outside it. The editor can mount just
  // before its row is selected, so only a change away from it counts.
  const selected = existing?.selected;
  const wasSelected = useRef(false);
  useEffect(() => {
    if (selected) wasSelected.current = true;
    else if (selected === false && wasSelected.current) {
      wasSelected.current = false;
      finishOutside.current();
    }
  }, [selected]);
  const editor = useRef<HTMLFormElement>(null);
  const placedCaret = useRef(false);
  useEffect(() => {
    const field = titleField.current;
    if (!existing || placedCaret.current || !field) return;
    placedCaret.current = true;
    field.setSelectionRange(field.value.length, field.value.length);
    // A touch opens the editor with no on-screen keyboard. A tap on a field
    // then puts the caret there.
    if (existing.focusTitle === false)
      editor.current?.focus({ preventScroll: true });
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
  const deadline = (
    <TaskDeadline
      due={due}
      needsTime={(existing?.task.reminders ?? []).some(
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
  );
  const moreDetails = existing?.moreDetails ? existing.openPanel : undefined;
  if (!parser && !parserFailed)
    return <LoadingState shape="list" rows={1} label="Loading task editor" />;
  return (
    <Card
      as="form"
      id={existing ? undefined : 'task-line'}
      aria-label={existing ? 'Edit task' : 'New task'}
      ref={editor}
      className={`data-text-focus:outline-offset-0 data-text-focus:outline-edge-line md:flex-row md:flex-wrap${existing ? ' ' + taskRowEditClassNames.card : ''}`}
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
          if (existing || !busy) close(true);
        }
        if (
          event.key === 'Enter' &&
          event.target instanceof HTMLTextAreaElement
        ) {
          event.preventDefault();
          if (!event.repeat) void add();
        }
      }}
      tabIndex={-1}
      data-unsaved={(existing && unsaved) || undefined}
    >
      <Inline
        gap={3}
        padX={existing ? undefined : 3}
        padY={existing ? undefined : 1}
        className={`min-w-0 md:basis-full ${existing ? taskRowEditClassNames.text : ''}`}
      >
        {existing && (
          <span className={taskRowEditClassNames.check}>
            <TaskCheck
              task={existing.task}
              completed={false}
              disabled={false}
              change={() => void complete()}
            />
          </span>
        )}
        <Stack gap={{ fine: 3, coarse: 0 }} className="min-w-0 flex-1">
          <TaskTitleField
            id={existing ? 'task-edit-title' : 'task-title'}
            field={titleField}
            line={line}
            parts={parts}
            change={changeTitle}
            keepAsText={keepAsText}
            memberName={name}
            autoFocus={existing?.focusTitle ?? true}
            readOnly={saving}
          />
          <div
            className={`${taskTextFieldClassName} ${taskRowEditClassNames.description}`}
          >
            <textarea
              rows={1}
              aria-label="Description"
              placeholder="Description"
              enterKeyHint="done"
              value={description}
              readOnly={saving}
              className={inlineTextAreaClassName('description')}
              onChange={(event) => setDescription(event.currentTarget.value)}
            />
          </div>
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
      </Inline>
      <div
        inert={saving}
        className={`min-w-0 md:flex md:grow md:items-center ${existing ? taskRowEditClassNames.options : ''} ${horizontalScrollFadeClassName('raised-card')}`}
      >
        <Inline
          ref={observeHorizontalScrollEdges}
          role="group"
          aria-label="Task options"
          gap={2}
          padX={existing ? undefined : 2}
          className={`${controlStripClassName()} ${existing ? taskRowEditClassNames.optionStrip : ''} min-w-0 max-md:overscroll-x-contain max-md:scroll-px-2 max-md:*:shrink-0 md:flex-wrap md:overflow-visible`}
        >
          {!priorityFirst && deadline}
          <TaskChoices
            priority={level}
            assignee={person}
            members={people}
            accountId={accountId}
            setPriority={setPriority}
            setAssignee={setAssignee}
            afterPriority={priorityFirst && deadline}
          />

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
          {existing?.openPanel && (
            <Inline gap={4} padX={1}>
              <TaskPanelMarks task={existing.task} open={existing.openPanel} />
            </Inline>
          )}
        </Inline>
      </div>
      <Inline
        gap={2}
        pad={2}
        justify="end"
        className={`bg-card-raised max-md:sticky max-md:bottom-0 max-md:z-10 rounded-b-xl md:grow${moreDetails ? ' max-md:justify-between' : ''}`}
      >
        {moreDetails && (
          <Button
            variant="ghost"
            icon={<PanelLeftIcon className="rotate-180" />}
            onClick={(event) => moreDetails(undefined, event.currentTarget)}
          >
            More details
          </Button>
        )}
        <Inline gap={2} justify="end">
          <Button
            variant="ghost"
            disabled={!existing && busy}
            onClick={() => close(true)}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={!canAdd}>
            {existing ? 'Save' : 'Add task'}
          </Button>
        </Inline>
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
  complete,
  openPanel,
  moreDetails,
  focusTitle,
  selected,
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
  complete: (row: HTMLElement | undefined) => void;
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
  openPanel: ExistingTask['openPanel'];
  moreDetails: boolean;
  focusTitle: boolean;
  selected: boolean;
}) {
  const key = task.workspaceId + task.id;
  const left = useRef(false);
  const closed = useRef(false);
  function closeEditor(restoreFocus: boolean) {
    closed.current = true;
    drafts.current = null;
    if (!restoreFocus) {
      close();
      return;
    }
    // The row must be back in the list before it can take the focus.
    flushSync(close);
    // A task that left the list gives the focus to the page heading.
    const row = left.current
      ? null
      : document.querySelector<HTMLElement>(
          `[data-task-row="${CSS.escape(key)}"]`,
        );
    const target = row ?? document.querySelector<HTMLElement>('main h1');
    if (target?.tagName === 'H1') target.tabIndex = -1;
    target?.focus();
    return row ?? undefined;
  }
  return (
    <TaskEditor
      {...props}
      close={closeEditor}
      existing={{
        task,
        zone: taskZone,
        complete: () => complete(closeEditor(true)),
        openPanel,
        moreDetails,
        focusTitle,
        selected,
        draft: {
          read: () =>
            drafts.current?.key === key ? drafts.current.draft : undefined,
          write: (draft) => {
            // React can run the last effect of the editor after it closes. A
            // draft from it would give the next edit an old revision.
            if (!closed.current) drafts.current = { key, draft };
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
