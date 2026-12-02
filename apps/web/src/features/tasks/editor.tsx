import { taskMemberName } from '../../lib/task-member-name.ts';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  floatingTimeAt,
  generateUUID,
  type TaskMember,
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
  Inline,
  Stack,
  WorkspaceIcon,
  Notice,
  Menu,
  inlineTextAreaClassName,
  LoadingState,
  taskBoxClassName,
  taskCheckTargetClassName,
  rowClassName,
  taskPropertyRowClassName,
} from '@notesapp/ui';
import { ReminderButton } from './reminders.tsx';
import { TaskChoices } from './task-choices.tsx';
import { TaskRepeatChoice } from './repeat-fields.tsx';
import { useTaskDirectory } from './members.tsx';
import { TaskDeadline } from './deadline.tsx';
import { useTaskParser, localDateOrder } from './parser.ts';
import { TaskTitleField } from './title-field.tsx';
import { writableRepeat, type newTaskDestination } from './input.ts';

export function TaskEditor({
  addedTo,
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
  addedTo: ReturnType<typeof newTaskDestination>;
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
  const insidePress = useRef<Event | null>(null);
  useEffect(() => {
    if (line || description) return;
    function outside(event: PointerEvent) {
      if (
        event !== insidePress.current &&
        !(
          event.target instanceof Element &&
          event.target.closest('[aria-controls="task-line"], #task-add-notice')
        )
      )
        close(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [line, description, close]);
  const order = localDateOrder(instant);
  const selectedZone =
    people.find((member) => member.accountId === assignee)?.timeZone ?? zone;
  const parsed = parser?.parseTaskInput(line, {
    instant,
    timeZone: selectedZone,
    dateOrder: order,
    members:
      assignee === null
        ? people
        : people.map((member) => ({ ...member, timeZone: selectedZone })),
  });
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
    if (!parsed?.title.trim() || busy) return;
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
  const editor = useRef<HTMLDivElement>(null);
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
    <Stack gap={{ fine: 2, coarse: 1 }}>
      <Stack
        id="task-line"
        ref={editor}
        gap={1}
        onPointerDownCapture={(event) => {
          insidePress.current = event.nativeEvent;
        }}
        onKeyDown={(event) => {
          if (
            event.defaultPrevented ||
            event.nativeEvent.isComposing ||
            !(event.target instanceof Node) ||
            !event.currentTarget.contains(event.target)
          )
            return;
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
      >
        <Inline
          gap={2}
          align="start"
          className={rowClassName({
            density: 'list',
            contentEdge: true,
            interactive: false,
            className: 'items-start! bg-hover',
          })}
        >
          <span
            aria-hidden="true"
            className={
              taskCheckTargetClassName() + ' h-lh! coarse:h-touch-target!'
            }
          >
            <span className={taskBoxClassName()} />
          </span>
          <Stack gap={0.5} className="min-w-0 flex-1">
            <TaskTitleField
              line={line}
              parts={parts}
              change={setLine}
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
            {parsed?.issues.map((issue) =>
              issue.reason === 'ambiguous_member' ? (
                <Stack key={issue.start} gap={1}>
                  <span>Choose a member</span>
                  {issue.accounts.map((id) => (
                    <Button
                      key={id}
                      variant="ghost"
                      size="compact"
                      onClick={() => {
                        setAssignee(id);
                        setLine(
                          line.slice(0, issue.start) + line.slice(issue.end),
                        );
                      }}
                    >
                      {name(id)}
                    </Button>
                  ))}
                </Stack>
              ) : (
                <p key={issue.start} className="text-secondary text-muted">
                  {issue.reason === 'invalid_repeat'
                    ? 'The repeat rule has no deadline in this period.'
                    : 'One part conflicts with another part.'}
                </p>
              ),
            )}
            <Inline gap={1} wrap className={taskPropertyRowClassName}>
              <TaskDeadline
                due={due}
                needsTime={reminders.some((r) => r.kind !== 'absolute')}
                repeat={repeatRule}
                zone={dueZone}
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
                      setReminders((values) =>
                        values.filter((r) => r.id !== id),
                      ),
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
                    },
                  }))}
                >
                  {workspaceName}
                </Menu>
              )}
            </Inline>
            {parserFailed && (
              <Notice
                tone="problem"
                message="Task input could not load. Open the editor again."
              />
            )}
            {failure && <Notice tone="problem" message={failure} />}
          </Stack>
        </Inline>
      </Stack>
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
