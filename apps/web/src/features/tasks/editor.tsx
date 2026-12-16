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
import {
  TaskCheck,
  TaskPanelMarks,
  type TaskPanelField,
} from './task-facts.tsx';
import {
  AssigneeMemberRow,
  moveTaskChoiceFocus,
  TaskChoices,
} from './task-choices.tsx';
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
    /** Forgets the draft once nothing in it waits to be saved. */
    discard: () => void;
  };
  /** Closes the editor and completes the task. */
  complete: (task: Task) => void;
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

/** The pause in typing after which a text change saves. */
const textSaveDelay = 1200;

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
    if (existing) return finish(true);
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
  /** The fields that differ from a task, or `undefined` when none do. */
  function fieldsFrom(base: Task) {
    return taskEditFields(base, {
      // An untouched title is sent as saved, so a property edit leaves it.
      // An empty title keeps the saved one.
      title:
        line === base.title || !parsed?.title.trim()
          ? base.title
          : parsed.title,
      description,
      due,
      priority: level,
      assigneeId: person || null,
      repeat: repeatRule,
    });
  }
  const unsaved = useRef<(base: Task) => boolean>(() => false);
  unsaved.current = (base) => !!parsed && fieldsFrom(base) !== undefined;
  // Each save starts after the one before it ends and reads the editor as it
  // is then, so two quick changes never send an old revision twice.
  const saveQueue = useRef<Promise<boolean>>(Promise.resolve(true));
  const saveTimer = useRef(0);
  const saveLatest = useRef<() => Promise<boolean>>(() =>
    Promise.resolve(true),
  );
  saveLatest.current = async () => {
    if (!existing || !parsed || ambiguous) return !existing;
    if ((timed || repeatRule) && !day) {
      setFailure('Set a deadline date.');
      return false;
    }
    if (!timed && existing.task.reminders.some((r) => r.kind !== 'absolute')) {
      setFailure('Set a deadline time for this reminder.');
      return false;
    }
    const base = original ?? existing.task;
    const fields = fieldsFrom(base);
    if (!fields) {
      setFailure('');
      return true;
    }
    setBusy(true);
    try {
      if (await existing.update(fields, base.revision)) {
        setFailure('');
        await baseAfter(base.revision);
        return true;
      }
      setFailure('The task could not be saved on this device. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  // A save ends once the editor has the saved revision as its base, so the
  // next save compares the fields with what this one saved.
  const baseWaits = useRef<{ revision: number; done: () => void }[]>([]);
  const baseRevision = (original ?? existing?.task)?.revision ?? 0;
  useEffect(() => {
    baseWaits.current = baseWaits.current.filter((wait) => {
      if (baseRevision <= wait.revision) return true;
      wait.done();
      return false;
    });
  }, [baseRevision]);
  function baseAfter(revision: number) {
    return new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, 3000);
      baseWaits.current.push({
        revision,
        done: () => {
          window.clearTimeout(timer);
          resolve();
        },
      });
    });
  }
  function saveNow() {
    window.clearTimeout(saveTimer.current);
    saveQueue.current = saveQueue.current.then(() => saveLatest.current());
    return saveQueue.current;
  }
  function saveSoon() {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => void saveNow(), textSaveDelay);
  }
  useEffect(() => () => window.clearTimeout(saveTimer.current), []);
  // A choice in a picker saves at once. The first run is the mount.
  const choices = JSON.stringify([
    date,
    time,
    assignee,
    priority,
    manualRepeat,
  ]);
  const savedChoices = useRef(choices);
  useEffect(() => {
    if (!existing || savedChoices.current === choices) return;
    savedChoices.current = choices;
    void saveNow();
  });
  // A saved change comes back as a new revision. The editor takes it as its
  // base, and when nothing else waits it shows the task as saved, so a typed
  // date leaves the title once it is a field.
  const liveTask = existing?.task;
  useEffect(() => {
    if (!liveTask || !original || liveTask.revision <= original.revision)
      return;
    const clean = !unsaved.current(liveTask);
    setOriginal(liveTask);
    if (!clean) return;
    setLine(liveTask.title);
    setDescription(liveTask.description);
    setDate(null);
    setTime(null);
    setAssignee(null);
    setPriority(null);
    setRepeat(undefined);
    setAssigneeChoices([]);
    savedChoices.current = JSON.stringify([null, null, null, null, undefined]);
  }, [liveTask, original]);
  const discardDraft = existing?.draft?.discard;
  const latestTask = useRef(liveTask);
  latestTask.current = liveTask;
  useEffect(
    () => () => {
      const task = latestTask.current;
      if (discardDraft && task && !unsaved.current(task)) discardDraft();
    },
    [discardDraft],
  );
  function finish(restoreFocus: boolean) {
    void saveNow().then((saved) => {
      if (saved) close(restoreFocus);
    });
  }
  const completing = useRef(false);
  function complete() {
    if (!existing || completing.current) return;
    completing.current = true;
    void saveNow().then((saved) => {
      completing.current = false;
      if (saved) existing.complete(latestTask.current ?? existing.task);
    });
  }
  finishOutside.current = () => {
    if (!existing) close(false);
    else finish(false);
  };
  // A selection that moves away, such as Back in the browser, closes the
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
          if (existing) finish(true);
          else if (!busy) close(true);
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
      data-save-failed={(existing && failure) || undefined}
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
              change={complete}
            />
          </span>
        )}
        <Stack gap={0.5} className="min-w-0 flex-1">
          <TaskTitleField
            id={existing ? 'task-edit-title' : 'task-title'}
            field={titleField}
            line={line}
            parts={parts}
            change={(value) => {
              changeTitle(value);
              if (existing) saveSoon();
            }}
            remove={remove}
            memberName={name}
            autoFocus={existing?.focusTitle ?? true}
            onBlur={
              existing
                ? () => {
                    if (!line.trim() || !parsed?.title.trim())
                      setLine(original?.title ?? line);
                    void saveNow();
                  }
                : undefined
            }
          />
          <textarea
            rows={1}
            aria-label="Description"
            placeholder="Description"
            enterKeyHint="done"
            value={description}
            className={inlineTextAreaClassName('description')}
            onChange={(event) => {
              setDescription(event.currentTarget.value);
              if (existing) saveSoon();
            }}
            onBlur={existing ? () => void saveNow() : undefined}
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
      </Inline>
      <div
        className={`min-w-0 md:flex md:grow md:items-center ${existing ? taskRowEditClassNames.options : ''} ${horizontalScrollFadeClassName('raised-card')}`}
      >
        <Inline
          ref={observeHorizontalScrollEdges}
          role="group"
          aria-label="Task options"
          gap={1}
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
            <TaskPanelMarks task={existing.task} open={existing.openPanel} />
          )}
        </Inline>
      </div>
      {existing ? (
        existing.moreDetails &&
        existing.openPanel && (
          <Inline pad={2} justify="end" className="md:grow">
            <Button
              variant="secondary"
              size="compact"
              icon={<PanelLeftIcon className="rotate-180" />}
              onClick={(event) =>
                existing.openPanel?.(undefined, event.currentTarget)
              }
            >
              More details
            </Button>
          </Inline>
        )
      ) : (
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
            Add task
          </Button>
        </Inline>
      )}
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
  complete: (task: Task, row: HTMLElement | undefined) => void;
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
  function closeEditor(restoreFocus: boolean) {
    drafts.current = null;
    // The row must be back in the list before it can take the focus.
    flushSync(close);
    if (!restoreFocus) return;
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
        complete: (latest) => complete(latest, closeEditor(true)),
        openPanel,
        moreDetails,
        focusTitle,
        selected,
        draft: {
          read: () =>
            drafts.current?.key === key ? drafts.current.draft : undefined,
          write: (draft) => {
            drafts.current = { key, draft };
          },
          discard: () => {
            if (drafts.current?.key === key) drafts.current = null;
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
