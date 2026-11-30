import { useState } from 'react';
import {
  generateUUID,
  type Task,
  type TaskMember,
  type Priority,
} from '@notesapp/core';
import type { UpdateTaskInput } from '@notesapp/api-client';
import {
  Button,
  Inline,
  Stack,
  TextField,
  TextAreaField,
  SelectField,
  SectionHeading,
  fieldClassName,
} from '@notesapp/ui';
import { TaskCheck } from './task-facts.tsx';
import { TaskDescription } from './description.tsx';
import { TaskDeadline } from './deadline.tsx';
import { writableRepeat } from './input.ts';
type Edit = Extract<UpdateTaskInput['command'], { kind: 'edit' }>['fields'];

export function TaskDetails({
  task,
  members,
  write,
  trash,
  readOnly,
  zone,
  workspaceName,
  accountId,
  complete,
  phone,
}: {
  task: Task;
  members: readonly TaskMember[];
  write: (command: UpdateTaskInput['command']) => Promise<void>;
  trash: () => Promise<void>;
  readOnly: boolean;
  zone: string;
  workspaceName: string;
  accountId: string;
  complete: () => Promise<void>;
  phone: boolean;
}) {
  const [editing, setEditing] = useState(false),
    [title, setTitle] = useState(task.title),
    [description, setDescription] = useState(task.description),
    [adding, setAdding] = useState(false),
    [minutes, setMinutes] = useState('60'),
    [kind, setKind] = useState('relative'),
    [date, setDate] = useState(task.due?.date ?? ''),
    [time, setTime] = useState(task.due?.time ?? '09:00');
  const edit = (fields: Edit) =>
    write({
      kind: 'edit',
      fields,
      ...(fields.due && (task.repeat || fields.repeat)
        ? { nextOccurrenceId: generateUUID() }
        : {}),
    });
  return (
    <Stack gap={4} pad={4}>
      {!phone && (
        <span className="text-secondary text-muted">{workspaceName}</span>
      )}
      {editing ? (
        <Stack gap={2}>
          <TextField
            id="details-title"
            label="Task name"
            value={title}
            onChange={setTitle}
          />
          <TextAreaField
            id="details-description"
            label="Description"
            value={description}
            onChange={setDescription}
          />
          <Inline gap={2}>
            <Button
              disabled={!title.trim()}
              onClick={() =>
                void edit({ title, description }).then(() => setEditing(false))
              }
            >
              Save
            </Button>
            <Button variant="secondary" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </Inline>
        </Stack>
      ) : (
        <Stack gap={1}>
          <Inline gap={2} align="start">
            {task.state === 'open' && (
              <TaskCheck
                task={task}
                completed={false}
                disabled={readOnly}
                change={() => void complete()}
              />
            )}
            <h2 className="text-title-header text-strong">{task.title}</h2>
          </Inline>
          {task.description && <TaskDescription text={task.description} />}
          {!readOnly && (
            <Button
              variant="ghost"
              size="compact"
              onClick={() => {
                setTitle(task.title);
                setDescription(task.description);
                setEditing(true);
              }}
            >
              Edit
            </Button>
          )}
        </Stack>
      )}
      <fieldset disabled={readOnly}>
        <Stack gap={2}>
          <TaskDeadline
            due={task.due}
            repeat={task.repeat ? writableRepeat(task.repeat) : null}
            disabled={readOnly}
            zone={zone}
            needsTime={task.reminders.some((r) => r.kind !== 'absolute')}
            change={({ due, repeat }) => void edit({ due, repeat })}
          />
          <SelectField
            id="details-priority"
            label="Priority"
            value={String(task.priority)}
            options={[1, 2, 3, 4].map((p) => ({
              value: String(p),
              label: 'P' + p,
            }))}
            onChange={(v) => {
              const priority: Priority =
                v === '1' ? 1 : v === '2' ? 2 : v === '3' ? 3 : 4;
              void edit({ priority });
            }}
          />
          <SelectField
            id="details-assignee"
            label="Assignee"
            value={task.assigneeId ?? ''}
            options={[
              { value: '', label: 'Unassigned' },
              ...members.map((m) => ({ value: m.accountId, label: m.name })),
            ]}
            onChange={(v) => void edit({ assigneeId: v || null })}
          />
        </Stack>
      </fieldset>
      <Stack gap={2}>
        <SectionHeading label="Reminders" />
        {task.reminders.map((r) => (
          <Inline key={r.id} gap={2} justify="between">
            <span>
              {r.kind === 'automatic'
                ? 'Automatic'
                : r.kind === 'absolute'
                  ? r.date + ', ' + r.time
                  : r.minutes === 0
                    ? 'At the deadline'
                    : r.minutes + ' minutes before'}
            </span>
            {!readOnly && (
              <Button
                variant="ghost"
                size="compact"
                onClick={() => void write({ kind: 'removeReminder', id: r.id })}
              >
                Remove
              </Button>
            )}
          </Inline>
        ))}
        {!readOnly &&
          task.reminders.length < 10 &&
          (adding ? (
            <Stack gap={2}>
              <SelectField
                id="reminder-type"
                label="Reminder type"
                value={kind}
                options={[
                  { value: 'relative', label: 'Before the deadline' },
                  { value: 'absolute', label: 'At a date and time' },
                ]}
                onChange={setKind}
              />
              {kind === 'relative' ? (
                <TextField
                  id="reminder-minutes"
                  label="Minutes before"
                  inputType="number"
                  value={minutes}
                  onChange={setMinutes}
                />
              ) : (
                <Inline gap={2}>
                  <label>
                    Date
                    <input
                      className={fieldClassName()}
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.currentTarget.value)}
                    />
                  </label>
                  <label>
                    Time
                    <input
                      className={fieldClassName()}
                      type="time"
                      value={time}
                      onChange={(e) => setTime(e.currentTarget.value)}
                    />
                  </label>
                </Inline>
              )}
              <Inline gap={2}>
                <Button variant="secondary" onClick={() => setAdding(false)}>
                  Cancel
                </Button>
                <Button
                  disabled={
                    kind === 'relative'
                      ? !task.due?.time ||
                        minutes === '' ||
                        !Number.isInteger(Number(minutes)) ||
                        Number(minutes) < 0 ||
                        Number(minutes) > 40320
                      : !date || !time
                  }
                  onClick={() => {
                    const reminder =
                      kind === 'relative'
                        ? {
                            kind: 'relative' as const,
                            id: generateUUID(),
                            minutes: Number(minutes),
                          }
                        : {
                            kind: 'absolute' as const,
                            id: generateUUID(),
                            date,
                            time,
                            occurrenceId: task.occurrenceId,
                            spent: false,
                          };
                    void write({ kind: 'addReminder', reminder }).then(() =>
                      setAdding(false),
                    );
                  }}
                >
                  Add reminder
                </Button>
              </Inline>
            </Stack>
          ) : (
            <Button
              variant="ghost"
              onClick={() => {
                setKind(task.due?.time ? 'relative' : 'absolute');
                setAdding(true);
              }}
            >
              Add reminder
            </Button>
          ))}
      </Stack>
      <span className="text-secondary text-muted">
        Added by{' '}
        {task.createdBy === accountId
          ? 'you'
          : (members.find((m) => m.accountId === task.createdBy)?.name ??
            'a former member')}
        .
      </span>
      {phone && !readOnly && task.state === 'open' && (
        <Button full onClick={() => void complete()}>
          Complete
        </Button>
      )}
      {task.source?.url && /^https?:\/\//i.test(task.source.url) && (
        <a href={task.source.url} target="_blank" rel="noreferrer">
          Open source
        </a>
      )}
      {!readOnly && (
        <Button variant="ghost" tone="danger" onClick={() => void trash()}>
          Move to Trash
        </Button>
      )}
    </Stack>
  );
}
