import { useState } from 'react';
import {
  floatingTimeAt,
  generateUUID,
  type TaskMember,
  type InputRange,
  type TaskPart,
  type Priority,
} from '@notesapp/core';
import type { CreateTaskInput, TaskRepeat } from '@notesapp/api-client';
import {
  Button,
  Inline,
  Stack,
  TextAreaField,
  SelectField,
  Notice,
} from '@notesapp/ui';
import { TaskDeadline } from './deadline.tsx';
import { useTaskParser, localDateOrder } from './parser.ts';
import { TaskTitleField } from './title-field.tsx';
import { keepAfterEdit, resultText, writableRepeat } from './input.ts';

export function TaskEditor({
  accountId,
  deviceId,
  members,
  zone,
  initialDate,
  save,
  close,
}: {
  accountId: string;
  deviceId: string;
  members: readonly TaskMember[];
  zone: string;
  initialDate: string;
  save: (body: CreateTaskInput) => Promise<void>;
  close: () => void;
}) {
  const [line, setLine] = useState(''),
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
    members.find((m) => m.accountId === id)?.name ?? 'You';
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
        occurrenceId: generateUUID(),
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
      await save(body);
      close();
    } catch {
      setFailure('The task could not be saved on this device. Try again.');
    } finally {
      setBusy(false);
    }
  }
  function describe(part: TaskPart) {
    return resultText(part, line, name);
  }
  return (
    <Stack
      as="form"
      gap={3}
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
        {parts.map(describe).join('. ')}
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
                aria-label={
                  'Keep ' + line.slice(part.start, part.end) + ' in title'
                }
                onClick={() => keep(part)}
              >
                {line.slice(part.start, part.end)}
              </Button>
            ))}
          </Inline>
        </Stack>
      )}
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
      <TextAreaField
        id="task-description"
        label="Description"
        value={description}
        onChange={setDescription}
      />
      <Inline gap={2} wrap>
        <TaskDeadline
          due={day ? { date: day, ...(timed ? { time: timed } : {}) } : null}
          repeat={repeatRule}
          zone={members.find((m) => m.accountId === person)?.timeZone ?? zone}
          change={({ due, repeat }) => {
            setDate(due?.date ?? '');
            setTime(due?.time ?? '');
            setRepeat(repeat);
          }}
        />
        <SelectField
          id="task-priority"
          label="Priority"
          value={String(level)}
          options={[1, 2, 3, 4].map((p) => ({
            value: String(p),
            label: 'P' + p,
          }))}
          onChange={(v) =>
            setPriority(v === '1' ? 1 : v === '2' ? 2 : v === '3' ? 3 : 4)
          }
        />
        <SelectField
          id="task-assignee"
          label="Assignee"
          value={person}
          options={[
            { value: '', label: 'Unassigned' },
            ...members.map((m) => ({ value: m.accountId, label: m.name })),
          ]}
          onChange={setAssignee}
        />
      </Inline>
      {parserFailed && (
        <Notice
          tone="problem"
          message="Task input could not load. Open the editor again."
        />
      )}
      {failure && <Notice tone="problem" message={failure} />}
      <Inline gap={2} justify="end">
        <Button variant="secondary" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !parsed?.title.trim()}>
          Add task
        </Button>
      </Inline>
    </Stack>
  );
}
