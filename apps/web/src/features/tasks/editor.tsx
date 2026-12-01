import { taskMemberName } from '../../lib/task-member-name.ts';
import { useState } from 'react';
import {
  floatingTimeAt,
  generateUUID,
  type TaskMember,
  type InputRange,
  type Priority,
} from '@notesapp/core';
import type {
  CreateTaskInput,
  TaskRepeat,
  TaskReminder,
} from '@notesapp/api-client';
import { Button, Inline, Stack, WorkspaceIcon, Notice } from '@notesapp/ui';
import { offsetLabel, ReminderButton } from './reminders.tsx';
import { TaskChoices } from './task-choices.tsx';
import { dayLabel, repeatLabel } from './task-facts.tsx';
import { TaskDeadline } from './deadline.tsx';
import { useTaskParser, localDateOrder } from './parser.ts';
import { TaskTitleField } from './title-field.tsx';
import { keepAfterEdit, writableRepeat } from './input.ts';

export function TaskEditor({
  accountId,
  deviceId,
  members,
  zone,
  initialDate,
  initialTitle,
  workspaceName,
  created,
  save,
  close,
}: {
  accountId: string;
  deviceId: string;
  members: readonly TaskMember[];
  zone: string;
  initialDate: string;
  initialTitle: string;
  workspaceName: string;
  created: () => void;
  save: (body: CreateTaskInput) => Promise<void>;
  close: () => void;
}) {
  const [line, setLine] = useState(initialTitle),
    [kept, setKept] = useState<InputRange[]>([]),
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
  const order = localDateOrder(instant);
  const selectedZone =
    members.find((member) => member.accountId === assignee)?.timeZone ?? zone;
  const parsed = parser?.parseTaskInput(line, {
    instant,
    timeZone: selectedZone,
    dateOrder: order,
    members:
      assignee === null
        ? members
        : members.map((member) => ({ ...member, timeZone: selectedZone })),
    keep: kept,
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
            members.find(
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
    taskMemberName(members.find((m) => m.accountId === id)?.name ?? 'You');
  const keep = (part: InputRange) => setKept((current) => [...current, part]);
  function changeLine(value: string) {
    setKept(keepAfterEdit(line, value, kept));
    setLine(value);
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
        due: day ? { date: day, ...(timed ? { time: timed } : {}) } : null,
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
      await save(body);
      created();
    } catch {
      setFailure('The task could not be saved on this device. Try again.');
    } finally {
      setBusy(false);
    }
  }
  const preview = [
    day ? [dayLabel(day), timed].filter(Boolean).join(', ') : '',
    repeatRule ? repeatLabel(repeatRule) : '',
    parts.some((p) => p.kind === 'priority') || priority !== null
      ? 'P' + level
      : '',
    parts.some((p) => p.kind === 'assignee') || assignee !== null
      ? person
        ? 'Assigned to ' + name(person)
        : 'Unassigned'
      : '',
  ]
    .filter(Boolean)
    .join('. ');
  return (
    <Stack
      as="form"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.stopPropagation();
          close();
        }
      }}
      gap={2}
      pad={3}
      className="rounded-md border border-edge-line"
      onSubmit={(event) => {
        event.preventDefault();
        void add();
      }}
    >
      <TaskTitleField
        line={line}
        parts={parts}
        change={changeLine}
        keep={keep}
      />
      <div
        id="task-parse-result"
        aria-live="polite"
        className="text-secondary text-muted empty:hidden"
      >
        {parts.length > 0 && (
          <Stack gap={0.5}>
            <strong className="text-body text-strong">{parsed?.title}</strong>
            <span>{preview}</span>
          </Stack>
        )}
      </div>
      {parts.length > 0 && (
        <Stack gap={1}>
          <Inline gap={1} wrap>
            <span className="text-secondary text-muted">Keep as text</span>
            {parts.map((part) => (
              <Button
                key={part.start}
                size="compact"
                variant="secondary"
                label={'Keep ' + line.slice(part.start, part.end) + ' in title'}
                onClick={() => keep(part)}
              >
                {line.slice(part.start, part.end)}
              </Button>
            ))}
          </Inline>
        </Stack>
      )}
      <textarea
        rows={1}
        aria-label="Description"
        placeholder="Description"
        value={description}
        className="order-first w-full resize-none field-sizing-content rounded-sm bg-transparent text-secondary text-strong focus-visible:outline-focus"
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
                  changeLine(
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
      <Inline gap={2} wrap>
        <TaskDeadline
          due={day ? { date: day, ...(timed ? { time: timed } : {}) } : null}
          needsTime={reminders.some((r) => r.kind !== 'absolute')}
          repeat={repeatRule}
          zone={members.find((m) => m.accountId === person)?.timeZone ?? zone}
          change={({ due, repeat }) => {
            setDate(due?.date ?? '');
            setTime(due?.time ?? '');
            setRepeat(repeat);
          }}
        />
        <TaskChoices
          priority={level}
          assignee={person}
          members={members}
          accountId={accountId}
          setPriority={setPriority}
          setAssignee={setAssignee}
        />
        {reminders.length < 10 && (
          <ReminderButton
            chip
            count={reminders.length}
            due={day ? { date: day, ...(timed ? { time: timed } : {}) } : null}
            occurrenceId={occurrenceId}
            save={async (reminder) =>
              setReminders((values) => [...values, reminder])
            }
          />
        )}
      </Inline>
      {reminders.map((r) => (
        <Button
          key={r.id}
          className="self-start"
          variant="ghost"
          size="compact"
          onClick={() =>
            setReminders((values) => values.filter((v) => v.id !== r.id))
          }
        >
          Remove{' '}
          {r.kind === 'absolute'
            ? r.date + ', ' + r.time
            : r.kind === 'relative'
              ? offsetLabel(r.minutes)
              : 'automatic reminder'}
        </Button>
      ))}
      {parserFailed && (
        <Notice
          tone="problem"
          message="Task input could not load. Open the editor again."
        />
      )}
      {failure && <Notice tone="problem" message={failure} />}
      <Inline gap={2} justify="between" wrap>
        <Inline gap={1} className="text-secondary text-muted">
          <WorkspaceIcon />
          {workspaceName}
        </Inline>
        <Inline gap={2}>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !parsed?.title.trim()}>
            Add task
          </Button>
        </Inline>
      </Inline>
    </Stack>
  );
}
