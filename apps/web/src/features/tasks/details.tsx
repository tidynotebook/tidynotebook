import { taskMemberName } from '../../lib/task-member-name.ts';
import { useState } from 'react';
import {
  floatingTimeAt,
  generateUUID,
  type Task,
  type TaskCompletion,
  type TaskMember,
} from '@notesapp/core';
import type { UpdateTaskInput } from '@notesapp/api-client';
import {
  Button,
  DialogHeaderAction,
  DialogBody,
  DialogFooter,
  Notice,
  Inline,
  Stack,
  TextField,
  TextAreaField,
  WorkspaceIcon,
  MoreIcon,
  CloseIcon,
  IconButton,
  Menu,
} from '@notesapp/ui';
import { TaskChoices, TaskFieldRow } from './task-choices.tsx';
import { dayLabel, TaskCheck } from './task-facts.tsx';
import { TaskRepeatChoice } from './repeat-fields.tsx';
import { TaskReminders } from './reminders.tsx';
import { copyText } from '../../platform.ts';
import { useSession } from '../../app.tsx';
import { TaskDescription } from './description.tsx';
import { TaskDeadline } from './deadline.tsx';
import { writableRepeat } from './input.ts';
type Edit = Extract<UpdateTaskInput['command'], { kind: 'edit' }>['fields'];

export function TaskDetails({
  task,
  list,
  members,
  write,
  trash,
  readOnly,
  zone,
  workspaceName,
  accountId,
  completion,
  complete,
  copy,
  phone,
  close,
  overlay,
}: {
  task: Task;
  list: string;
  members: readonly TaskMember[];
  write: (command: UpdateTaskInput['command']) => Promise<void>;
  trash: () => Promise<void>;
  readOnly: boolean;
  zone: string;
  workspaceName: string;
  accountId: string;
  completion: TaskCompletion | undefined;
  complete: () => Promise<void>;
  copy: () => Promise<void>;
  phone: boolean;
  close: () => void;
  overlay: boolean;
}) {
  const [editing, setEditing] = useState(false),
    [title, setTitle] = useState(task.title),
    [description, setDescription] = useState(task.description);
  const { account } = useSession();
  const minutes = account?.preferences.tasks?.automaticReminderMinutes;
  const automaticMinutes =
    task.assigneeId === accountId
      ? minutes === undefined
        ? 0
        : minutes
      : null;
  const edit = (fields: Edit) =>
    write({
      kind: 'edit',
      fields,
      ...(fields.due !== undefined && (task.repeat || fields.repeat)
        ? { nextOccurrenceId: generateUUID() }
        : {}),
    });
  const startEdit = () => {
    setTitle(task.title);
    setDescription(task.description);
    setEditing(true);
  };
  const done = task.state === 'completed';
  const finished =
    completion && floatingTimeAt(Date.parse(completion.completedAt), zone).date;
  const stateLabel = finished
    ? 'Completed ' +
      (finished === floatingTimeAt(Date.now(), zone).date
        ? 'today'
        : dayLabel(finished))
    : 'Completed';
  const [copyFailed, setCopyFailed] = useState(false);
  const link =
    window.location.origin +
    '/w/' +
    task.workspaceId +
    '/tasks/' +
    list +
    '/' +
    task.id;
  const actions = (
    <Menu
      trigger="toolbar"
      label="Task actions"
      icon={<MoreIcon />}
      items={[
        {
          id: 'link',
          label: 'Copy link to task',
          onSelect: () => void copyText(link).then((ok) => setCopyFailed(!ok)),
        },
        ...(!readOnly
          ? [
              { id: 'copy', label: 'Make a copy', onSelect: () => void copy() },
              { id: 'edit', label: 'Edit task', onSelect: startEdit },
              {
                id: 'trash',
                label: 'Move to Trash',
                danger: true,
                onSelect: () => void trash().then(close),
              },
            ]
          : []),
      ]}
    />
  );
  const editActions = (
    <>
      <Button
        disabled={!title.trim()}
        onClick={() =>
          void edit({ title, description }).then(() => setEditing(false))
        }
      >
        Save
      </Button>
      <Button variant="ghost" onClick={() => setEditing(false)}>
        Cancel
      </Button>
    </>
  );
  const content = (
    <Stack
      gap={3}
      padX={phone ? 0 : 4}
      padY={phone ? 0 : 3}
      className="overflow-x-clip"
    >
      {!phone && (
        <Inline gap={2} justify="between">
          <Inline gap={1} className="min-w-0 text-secondary text-muted">
            <WorkspaceIcon />
            <span className="truncate">{workspaceName}</span>
          </Inline>
          <Inline gap={0}>
            {actions}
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
      {phone && <DialogHeaderAction>{actions}</DialogHeaderAction>}
      {copyFailed && <Notice message={'Copy this link: ' + link} />}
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
            size="growing"
            label="Description"
            value={description}
            onChange={setDescription}
          />
          {!phone && <Inline gap={2}>{editActions}</Inline>}
        </Stack>
      ) : (
        <Stack gap={1}>
          <Inline gap={2} align="start">
            {(!phone || done) && (
              <TaskCheck
                task={task}
                completed={done}
                disabled={readOnly || (done && !completion)}
                change={() => void complete()}
              />
            )}
            <h2 className="wrap-anywhere text-title-header text-strong">
              {task.title}
            </h2>
          </Inline>
          {done && (
            <span role="status" className="text-secondary text-muted">
              {stateLabel}
            </span>
          )}
          {task.description && <TaskDescription text={task.description} />}
        </Stack>
      )}
      <fieldset className="min-w-0" disabled={readOnly}>
        <Stack gap={0}>
          <TaskFieldRow label="Deadline">
            <TaskDeadline
              row
              due={task.due}
              repeat={task.repeat ? writableRepeat(task.repeat) : null}
              disabled={readOnly}
              zone={zone}
              needsTime={task.reminders.some((r) => r.kind !== 'absolute')}
              change={({ due, repeat }) => void edit({ due, repeat })}
            />
          </TaskFieldRow>
          <TaskFieldRow label="Repeat">
            <TaskRepeatChoice
              date={task.due?.date ?? ''}
              repeat={task.repeat ? writableRepeat(task.repeat) : null}
              disabled={readOnly}
              change={(date, repeat) =>
                void edit(
                  task.due || !repeat ? { repeat } : { due: { date }, repeat },
                )
              }
            />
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
          {!done && (
            <TaskReminders
              task={task}
              zone={zone}
              automaticMinutes={automaticMinutes}
              readOnly={readOnly}
              write={write}
            />
          )}
        </Stack>
      </fieldset>
      <span className="text-secondary text-muted">
        Added by{' '}
        {task.createdBy === accountId
          ? 'you'
          : taskMemberName(
              members.find((m) => m.accountId === task.createdBy)?.name ??
                'a former member',
            )}
        .
      </span>
      {(phone || done) && !readOnly && (!done || completion) && (
        <Button full onClick={() => void complete()}>
          {done ? 'Reopen' : 'Complete'}
        </Button>
      )}
      {task.source?.url && /^https?:\/\//i.test(task.source.url) && (
        <a href={task.source.url} target="_blank" rel="noreferrer">
          Open source
        </a>
      )}
    </Stack>
  );
  return phone ? (
    <>
      <DialogBody>{content}</DialogBody>
      {editing && <DialogFooter preserveSecondary>{editActions}</DialogFooter>}
    </>
  ) : (
    content
  );
}
