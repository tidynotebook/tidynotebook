import { useState } from 'react';
import { generateUUID, type Task, type TaskMember } from '@notesapp/core';
import type { UpdateTaskInput } from '@notesapp/api-client';
import {
  Button,
  Inline,
  Stack,
  TextField,
  TextAreaField,
  SelectField,
  SectionHeading,
  WorkspaceIcon,
  MoreIcon,
  CloseIcon,
  IconButton,
  Menu,
  fieldClassName,
} from '@notesapp/ui';
import { TaskChoices, TaskFieldRow } from './task-choices.tsx';
import { TaskCheck, repeatLabel } from './task-facts.tsx';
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
  close,
  overlay,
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
  close: () => void;
  overlay: boolean;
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
  const startEdit = () => {
    setTitle(task.title);
    setDescription(task.description);
    setEditing(true);
  };
  return (
    <Stack gap={3} padX={phone ? 0 : 6} padY={phone ? 0 : 3}>
      {!phone && (
        <Inline gap={2} justify="between">
          <Inline gap={1} className="min-w-0 text-secondary text-muted">
            <WorkspaceIcon />
            <span className="truncate">{workspaceName}</span>
          </Inline>
          <Inline gap={0}>
            {!readOnly && (
              <Menu
                trigger="toolbar"
                label="Task actions"
                icon={<MoreIcon />}
                items={[
                  { id: 'edit', label: 'Edit task', onSelect: startEdit },
                  {
                    id: 'trash',
                    label: 'Move to Trash',
                    danger: true,
                    onSelect: () => void trash(),
                  },
                ]}
              />
            )}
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
          {!readOnly && phone && (
            <Button variant="ghost" size="compact" onClick={startEdit}>
              Edit
            </Button>
          )}
        </Stack>
      )}
      <fieldset disabled={readOnly}>
        <Stack gap={0}>
          <TaskFieldRow label="Deadline">
            <TaskDeadline
              due={task.due}
              repeat={task.repeat ? writableRepeat(task.repeat) : null}
              disabled={readOnly}
              zone={zone}
              needsTime={task.reminders.some((r) => r.kind !== 'absolute')}
              change={({ due, repeat }) => void edit({ due, repeat })}
            />
          </TaskFieldRow>
          <TaskFieldRow label="Repeat">
            <span className="text-body text-strong">
              {task.repeat ? repeatLabel(task.repeat) : 'None'}
            </span>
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
      {phone && !readOnly && (
        <Button variant="ghost" tone="danger" onClick={() => void trash()}>
          Move to Trash
        </Button>
      )}
    </Stack>
  );
}
