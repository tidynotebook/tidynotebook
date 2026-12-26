import { taskMemberName } from '../../lib/task-member-name.ts';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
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
  taskRowEditClassNames,
  LoadingState,
  controlStripClassName,
  horizontalScrollFadeClassName,
  observeHorizontalScrollEdges,
  PanelLeftIcon,
} from '@tidynotebook/ui';
import { useRowDraft, type KeptRowDraft } from './row-draft.ts';
import { LengthNotes, LineIssues } from './line-notes.tsx';
import { taskRowElement } from '../../lib/task-completion-selection.ts';
import { isTooLong } from '../../lib/task-limits.ts';
import type { EarlyCaret } from './early-editor.tsx';
import type { SavedEdit } from './task-edits.ts';
import { TaskCheck, TaskPanelMarks } from './task-facts.tsx';
import { type TaskPanelField } from './task-panel-field.ts';
import { AssigneeMemberRow, TaskChoices } from './task-choices.tsx';
import { moveTaskChoiceFocus } from './task-choice-focus.ts';
import { useTaskDirectory } from './task-directory.ts';
import { TaskDeadline } from './deadline.tsx';
import { useTaskParser } from './parser.ts';
import { useLineRanges } from './use-line-ranges.ts';
import { placeCaret } from './place-caret.ts';
import { rowAfterPlace } from './row-after.ts';
import { focusOrHeading } from './row-focus.ts';
import type { TaskWords } from './unsaved-tasks.ts';
import { usePressOutside } from './use-press-outside.ts';
import { DescriptionField } from './description-field.tsx';
import { editorCard } from './editor-card.ts';
import { TaskTitleField } from './title-field.tsx';
import {
  newTaskBody,
  writableRepeat,
  type newTaskDestination,
} from './input.ts';
import {
  editsChangedField,
  rollPastWeekday,
  taskEditFields,
  typedParts,
  type EditFields,
} from './inline-edit.ts';
import { useKeptDraft } from './use-kept-draft.ts';
import { useWordsClock } from './use-words-clock.ts';

/** The task that the editor changes in place of a new task. */
type ExistingTask = {
  task: Task;
  zone: string;
  /** Saves `fields` as a change of `seen`, the copy that the draft started from. */
  update: (seen: Task, fields: EditFields) => Promise<boolean>;
  /** Writes `fields` as a change of `seen`, with no other effect. */
  keep: (seen: Task, fields: EditFields) => Promise<boolean>;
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
  /** Saves at once: the person pressed Enter before this editor was there. */
  isDone?: boolean | undefined;
};

type SaveNewTask = (
  workspace: string,
  body: CreateTaskInput,
  words: TaskWords,
  /** The moment from which the words count. */
  instant: number,
) => void;

/** Why a new task cannot go to the chosen workspace of a form with a choice. */
const workspaceProblem = (
  workspaces: readonly { id: string }[],
  chosen: string,
) =>
  workspaces.length > 0 && !workspaces.some(({ id }) => id === chosen)
    ? 'You cannot add a task to this workspace. Choose another one.'
    : '';

function TaskEditor({
  accountId,
  deviceId,
  self,
  zone,
  initialDate,
  workspaces,
  save,
  keep,
  close,
  caret,
  focus,
  existing,
  draft: keptDraft,
}: {
  accountId: string;
  deviceId: string;
  self: TaskMember;
  zone: string;
  /** The day of a new task with no date, at a moment. */
  initialDate: (instant: number) => string;
  workspaces: readonly { id: string; name: string }[];
  /** Takes a new task over, with the words that the person typed. */
  save: SaveNewTask;
  keep: (workspace: string, body: CreateTaskInput) => Promise<unknown>;
  close: (restoreFocus: boolean) => void;
  /** The place of the caret in the name. It is at the end without it. */
  caret?: EarlyCaret | undefined;
  focus?: boolean;
  existing?: ExistingTask | undefined;
  draft: KeptRowDraft;
}) {
  // The task that the draft started from. Save sends only the fields that the
  // person changed from it, with its revision, so the server refuses a field
  // that another device changed after it.
  const [kept] = useState(() => keptDraft.read());
  const [original, setOriginal] = useState(kept.original);
  const [line, setLine] = useState(kept.line),
    [description, setDescription] = useState(kept.description);
  const [date, setDate] = useState<string | null>(kept.date),
    [time, setTime] = useState<string | null>(kept.time),
    [assignee, setAssignee] = useState<string | null>(kept.assignee),
    [priority, setPriority] = useState<Priority | null>(kept.priority);
  const lineRanges = useLineRanges(kept.ranges);
  const { ranges } = lineRanges;
  const [hideChoices, setHideChoices] = useState(false);
  const choiceList = useRef<HTMLDivElement>(null);
  const titleField = useRef<HTMLTextAreaElement>(null);
  const details = useRef<HTMLTextAreaElement>(null);
  // The options keep the order of the facts in the row, which has no mark for
  // P4. The order stays the same until the editor closes.
  const [priorityFirst] = useState(
    existing !== undefined && existing.task.priority !== 4,
  );
  const words = useWordsClock(),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState('');
  const { parser, failed: parserFailed } = useTaskParser();
  const [manualRepeat, setRepeat] = useState<TaskRepeat | null | undefined>(
    kept.repeat,
  );
  const [workspace, setWorkspace] = useState(kept.workspaceId);
  useRowDraft(
    keptDraft,
    {
      original,
      workspaceId: workspace,
      line,
      description,
      date,
      time,
      assignee,
      priority,
      ranges,
      repeat: manualRepeat,
    },
    (task, words) => {
      setOriginal(task);
      setDescription(words);
    },
  );
  const [occurrenceId] = useState(generateUUID);
  const directory = useTaskDirectory();
  const members = directory.get(workspace);
  const people = members?.length ? members : [self];
  const finishOutside = useRef<() => void>(() => close(false));
  const pressInside = usePressOutside(
    existing !== undefined,
    line + description,
    finishOutside,
  );
  const selectedZone =
    assignee === null
      ? (existing?.zone ?? zone)
      : (people.find((member) => member.accountId === assignee)?.timeZone ??
        zone);
  const parseContext: TaskParseContext = {
    ...words.reading(selectedZone),
    assigneeChoices: ranges.assigneeChoices,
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
              literal: text === line ? [...ranges.plain, ...literal] : literal,
            }),
          line,
          original.title,
        )
      : parser.parseTaskInput(line, { ...parseContext, literal: ranges.plain });
  const ambiguous = parsed?.issues.find(
    (issue) => issue.reason === 'ambiguous_member',
  );
  const title = parsed?.title ?? '';
  const tooLong = isTooLong(title, description);
  const canAdd = !!title.trim() && !ambiguous && !busy && !tooLong;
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
  words.follow(lineZone, parsed);
  const rolledDay =
    datePart && inheritedTime
      ? rollPastWeekday(
          line.slice(datePart.start, datePart.end),
          datePart.value,
          inheritedTime,
          floatingTimeAt(words.readAt, lineZone),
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
    ((original ? (original.due?.date ?? '') : initialDate(words.now)) ||
      (timed ? floatingTimeAt(words.now, lineZone).date : ''));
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
    lineRanges.move(line, value);
    words.typing(setLine)(value);
  }
  function keepAsText(range: InputRange, matches: readonly TaskPart[]) {
    lineRanges.keep(range);
    for (const { kind } of matches) {
      if (kind === 'priority') setPriority(null);
      if (kind === 'assignee') setAssignee(null);
      if (kind === 'repeat') setRepeat(undefined);
      if (kind === 'time' || kind === 'relativeTime') setTime(null);
      if (kind === 'date' || kind === 'relativeTime' || kind === 'repeat')
        setDate(null);
    }
  }
  const facts = {
    due,
    priority: level,
    assigneeId: person || null,
    repeat: repeatRule,
  };
  const newTask = (words: { title: string; description: string }) =>
    newTaskBody({ deviceId, occurrenceId, ...words, ...facts });
  async function add() {
    if (!parsed || !canAdd) return;
    if (existing) {
      if (await saveEdit(existing)) close(true);
      return;
    }
    const problem =
      workspaceProblem(workspaces, workspace) ||
      ((timed || repeatRule) && !day && 'Set a deadline date.');
    setFailure(problem || '');
    if (problem) return;
    const body = newTask({ title: parsed.title, description });
    save(workspace, body, { line, description }, words.readAt);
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
          ...facts,
        })
      : undefined;
  // The editor closes after a save, so it takes no more input during one.
  const saving = !!existing && busy;
  const unsaved = edited !== undefined || (!!existing && !!ambiguous);
  useEffect(() => {
    if (!liveTask || !original || liveTask.revision <= original.revision)
      return;
    const draftFields =
      line === original.title ? { ...edited } : { ...edited, title: line };
    if (editsChangedField(draftFields, original, liveTask)) return;
    setOriginal(liveTask);
    if (line === original.title) setLine(liveTask.title);
    if (description === original.description)
      setDescription(liveTask.description);
  });
  const draft = {
    existing,
    original,
    line,
    description,
    edited,
    end: keptDraft.end,
  };
  useKeptDraft(workspace, draft, (words) => keep(workspace, newTask(words)));
  /** Writes the draft to the store as one edit. False keeps the editor open. */
  async function saveEdit({ task, update }: ExistingTask) {
    if (busy || !parsed || ambiguous || tooLong) return false;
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
      if (await update(original, edited)) return true;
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
  useLayoutEffect(() => {
    const field = titleField.current;
    if (placedCaret.current || !field) return;
    placedCaret.current = true;
    if (existing?.isDone) void add();
    // A touch opens the editor with no on-screen keyboard. A tap on a field
    // then puts the caret there.
    if (focus && existing?.focusTitle === false)
      editor.current?.focus({ preventScroll: true });
    placeCaret(field, details.current, caret);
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
      now={words.now}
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
      {...editorCard(existing !== undefined)}
      onSubmit={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        void add();
      }}
      onPointerDownCapture={pressInside}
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
          close(true);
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
            autoFocus={focus && existing?.focusTitle !== false}
            readOnly={saving}
          />
          <DescriptionField
            field={details}
            value={description}
            readOnly={saving}
            change={setDescription}
          />
          <LengthNotes name={title} description={description} />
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
                        lineRanges.choose({
                          start: ambiguous.start,
                          end: ambiguous.end,
                          accountId: id,
                        });
                        titleField.current?.focus();
                      }}
                    />
                  ))}
              </Stack>
            </Stack>
          )}
          <LineIssues issues={parsed?.issues ?? []} />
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
                  lineRanges.clearChoices();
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
          <Button variant="ghost" onClick={() => close(true)}>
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
  failed,
  ...props
}: ComponentProps<typeof TaskEditor> & {
  editorKey: number;
  addedTo: ReturnType<typeof newTaskDestination>;
  failed: ReactNode;
}) {
  return (
    <Stack gap={{ fine: 2, coarse: 1 }}>
      <TaskEditor key={editorKey} {...props} />
      {failed}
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
  write,
  destinationOf,
  moved,
  close,
  complete,
  addButton,
  openPanel,
  moreDetails,
  focusTitle,
  selected,
  isDone,
  ...props
}: Omit<
  ComponentProps<typeof TaskEditor>,
  'initialDate' | 'workspaces' | 'save' | 'keep' | 'existing' | 'close'
> & {
  close: () => void;
  complete: (row: HTMLElement | undefined) => void;
  /** Takes the focus when the last task leaves the list. */
  addButton: () => HTMLElement | null;
  task: Task;
  /** The time zone of the task in the list: its assignee's, or its creator's. */
  taskZone: string;
  write: (seen: Task, command: UpdateTaskInput['command']) => Promise<boolean>;
  /** The list that a saved task moves to, when it leaves this one. */
  destinationOf: (task: Task) => { label: string } | null | undefined;
  moved: (seen: Task, fields: SavedEdit['fields'], label: string) => void;
  openPanel: ExistingTask['openPanel'];
  moreDetails: boolean;
  focusTitle: boolean;
  selected: boolean;
  isDone: boolean | undefined;
}) {
  const left = useRef(false);
  function closeEditor(restoreFocus: boolean) {
    if (!restoreFocus) {
      close();
      return;
    }
    const form = document.getElementById('task-edit-title');
    const next = left.current
      ? ((form && rowAfterPlace(form)) ?? addButton())
      : null;
    // The row must be back in the list before it can take the focus.
    flushSync(close);
    const row = left.current ? undefined : taskRowElement(task);
    focusOrHeading(row ?? next, document.querySelector('main h1'));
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
        isDone,
        keep: (seen, fields) => write(seen, { kind: 'edit', fields }),
        update: async (seen, fields) => {
          const saved = await write(seen, {
            kind: 'edit',
            fields,
            ...(fields.due !== undefined
              ? { nextOccurrenceId: generateUUID() }
              : {}),
          });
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
            const { due, repeat, assigneeId } = fields;
            moved(
              seen,
              {
                ...(due !== undefined && { due }),
                ...(repeat !== undefined && { repeat }),
                ...(assigneeId !== undefined && { assigneeId }),
              },
              destination.label,
            );
          }
          return saved;
        },
      }}
      initialDate={() => ''}
      workspaces={[]}
      save={() => undefined}
      keep={async () => undefined}
    />
  );
}
