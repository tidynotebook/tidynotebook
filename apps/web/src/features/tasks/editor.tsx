import { taskMemberName } from '../../lib/task-member-name.ts';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Link } from 'react-router';
import {
  floatingTimeAt,
  generateUUID,
  type TaskMember,
  type TaskParseContext,
  type TaskPart,
  type Priority,
} from '@notesapp/core';
import type {
  CreateTaskInput,
  TaskRepeat,
  TaskReminder,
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
}) {
  const [line, setLine] = useState(initialTitle),
    [description, setDescription] = useState('');
  const [date, setDate] = useState<string | null>(null),
    [time, setTime] = useState<string | null>(null),
    [assignee, setAssignee] = useState<string | null>(null),
    [priority, setPriority] = useState<Priority | null>(null);
  const [assigneeChoices, setAssigneeChoices] = useState<
    NonNullable<TaskParseContext['assigneeChoices']>
  >([]);
  const [hideChoices, setHideChoices] = useState(false);
  const choiceList = useRef<HTMLDivElement>(null);
  const titleField = useRef<HTMLTextAreaElement>(null);
  const [instant] = useState(Date.now),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState('');
  const { parser, failed: parserFailed } = useTaskParser();
  const [manualRepeat, setRepeat] = useState<TaskRepeat | null | undefined>();
  const [occurrenceId] = useState(generateUUID);
  const [reminders, setReminders] = useState<TaskReminder[]>([]);
  const [workspace, setWorkspace] = useState(workspaceId);
  const directory = useTaskDirectory();
  const members = directory.get(workspace);
  const people = members?.length ? members : [self];
  const pressInsideEditor = useRef(false);
  useEffect(() => {
    if (line || description) return;
    function startPress() {
      pressInsideEditor.current = false;
    }
    function outside(event: MouseEvent) {
      if (
        event.detail !== 0 &&
        !pressInsideEditor.current &&
        !(
          event.target instanceof Element &&
          event.target.closest('[aria-controls="task-line"], #task-add-notice')
        )
      )
        close(false);
    }
    // By click capture the target is fixed, and the form can close before a row navigates.
    document.addEventListener('pointerdown', startPress, true);
    document.addEventListener('click', outside, true);
    return () => {
      document.removeEventListener('pointerdown', startPress, true);
      document.removeEventListener('click', outside, true);
    };
  }, [line, description, close]);
  const order = localDateOrder(instant);
  const selectedZone =
    people.find((member) => member.accountId === assignee)?.timeZone ?? zone;
  const parsed = parser?.parseTaskInput(line, {
    instant,
    timeZone: selectedZone,
    dateOrder: order,
    assigneeChoices,
    members:
      assignee === null
        ? people
        : people.map((member) => ({ ...member, timeZone: selectedZone })),
  });
  const ambiguous = parsed?.issues.find(
    (issue) => issue.reason === 'ambiguous_member',
  );
  const canAdd = !!parsed?.title.trim() && !ambiguous && !busy;
  const parts = parsed?.parts ?? [];
  const relative = parts.find((part) => part.kind === 'relativeTime'),
    repeat = parts.find((part) => part.kind === 'repeat');
  const word = (kind: 'date' | 'time' | 'assignee') =>
    parts.flatMap((part) => (part.kind === kind ? [part.value] : []))[0];
  const timed = time ?? relative?.value.time ?? word('time') ?? '';
  const day =
    date ??
    relative?.value.date ??
    word('date') ??
    repeat?.value.anchor ??
    (initialDate ||
      (timed
        ? floatingTimeAt(
            instant,
            people.find(
              (member) => member.accountId === (assignee ?? word('assignee')),
            )?.timeZone ?? selectedZone,
          ).date
        : ''));
  const repeatRule =
    manualRepeat === undefined
      ? repeat
        ? writableRepeat(repeat.value)
        : null
      : manualRepeat;
  const level =
    priority ?? parts.find((part) => part.kind === 'priority')?.value ?? 4;
  const person = assignee ?? word('assignee') ?? accountId;
  const name = (id: string) =>
    taskMemberName(people.find((m) => m.accountId === id)?.name ?? 'You');
  const due = day ? { date: day, ...(timed ? { time: timed } : {}) } : null;
  const dueZone =
    people.find((member) => member.accountId === person)?.timeZone ?? zone;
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
  const editor = useRef<HTMLFormElement>(null);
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
      id="task-line"
      aria-label="New task"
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
            needsTime={reminders.some((r) => r.kind !== 'absolute')}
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
          </TaskChoices>
          {workspaces.length > 0 && (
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
          Add task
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
