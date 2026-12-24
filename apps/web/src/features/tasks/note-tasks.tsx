/** The tasks of the open note, in its side panel. */
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import {
  dailyNoteDate,
  floatingTimeAt,
  formatCalendarDate,
  generateUUID,
  type Task,
} from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import {
  Button,
  Inline,
  Stack,
  TextField,
  focusOutline,
  rowClassName,
} from '@tidynotebook/ui';
import { useFiles } from '../../shell/files-context.ts';
import { useNow } from '../../shell/now.ts';
import { useDailyNotes } from '../daily-notes/daily-notes-context.ts';
import { dayLabel } from './date-labels.ts';
import { taskDeadlineList } from './lists.ts';
import { noteTaskRows } from './note-source.ts';
import { createTaskCommands } from './task-commands.ts';
import { TaskCheck, TaskFacts } from './task-facts.tsx';
import { taskPath } from './task-path.ts';
import { useMakeNoteTasks } from './use-make-note-tasks.ts';
import { useTasks } from './use-tasks.ts';

/** The list of the day stays short beside the note. */
const dayLimit = 8;
const saveFailed = 'The task change could not be saved on this device.';

export function NoteTasks({
  store,
  workspaceId,
  fileId,
}: {
  readonly store: LocalStore;
  readonly workspaceId: string;
  readonly fileId: string;
}) {
  const view = useTasks(workspaceId);
  const now = useNow();
  const notes = useFiles().notes;
  const { settings } = useDailyNotes();
  const make = useMakeNoteTasks(store, workspaceId, fileId);
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const [showCompleted, setShowCompleted] = useState(false);
  const [message, setMessage] = useState('');
  const { account, role } = view;
  if (!account || !role) return null;
  const { accountId } = account;
  const readOnly = role === 'viewer';
  const today = floatingTimeAt(now, view.zone).date;
  const path = notes.find((note) => note.fileId === fileId)?.path;
  const date =
    path !== undefined && settings.status === 'ready'
      ? dailyNoteDate(path, settings.settings)
      : null;
  const day = date && formatCalendarDate(date);
  const rows = noteTaskRows(view.tasks, { fileId, day, today, kept });
  const commands = createTaskCommands({
    deviceId: store.deviceId,
    roles: new Map([[workspaceId, role]]),
    zoneOf: view.zoneOf,
    enqueue: (target, command) =>
      store.tasks.enqueue(accountId, target, command),
  });
  const completionOf = (task: Task) =>
    task.state === 'completed'
      ? view.completions
          .filter((item) => item.taskId === task.id)
          .sort((a, b) => b.completedAt.localeCompare(a.completedAt))[0]
      : undefined;

  async function change(task: Task) {
    const completion = completionOf(task);
    setMessage('');
    setKept((ids) => new Set(ids).add(task.id));
    try {
      if (completion) await commands.reopen(task, completion.id);
      else
        await commands.complete(
          task,
          generateUUID(),
          commands.ids().mutationId,
        );
    } catch {
      setMessage(saveFailed);
    }
  }

  const list = (tasks: readonly Task[], fromNote: boolean) => (
    <ul className="list-none">
      {tasks.map((task) => {
        const done = task.state === 'completed';
        return (
          <li
            key={task.id}
            className={rowClassName({ density: 'task', contentEdge: true })}
          >
            <Inline gap={2} align="start" className="w-full min-w-0">
              <TaskCheck
                task={task}
                completed={done}
                disabled={readOnly || (done && !completionOf(task))}
                change={() => void change(task)}
              />
              <Stack gap={0.5} className="min-w-0 flex-1">
                <Link
                  to={taskPath(
                    workspaceId,
                    taskDeadlineList(task, now, view.zoneOf(task)) ??
                      'completed',
                    task.id,
                  )}
                  className={`rounded-sm wrap-anywhere ${done ? 'text-muted line-through' : 'text-strong'} ${focusOutline}`}
                >
                  {task.title}
                </Link>
                {!done && (
                  <TaskFacts
                    task={fromNote ? { ...task, source: null } : task}
                    now={now}
                    zone={view.zoneOf(task)}
                    displayZone={view.zone}
                    overdueGroup={false}
                  />
                )}
              </Stack>
            </Inline>
          </li>
        );
      })}
    </ul>
  );

  const fromNote = [...rows.open, ...(showCompleted ? rows.completed : [])];
  if (view.failed)
    return (
      <p className="text-secondary text-muted">
        The tasks of this note did not load.
      </p>
    );
  return (
    <Stack gap={2}>
      {readOnly ? (
        fromNote.length + rows.ofDay.length + rows.completed.length === 0 && (
          <p className="text-secondary text-muted">This note has no tasks.</p>
        )
      ) : (
        <AddNoteTask
          add={async (text) => {
            const made = await make([{ text, fragment: '' }]);
            setMessage(made.message);
            return made.ok;
          }}
        />
      )}
      {fromNote.length > 0 && (
        <Stack gap={1}>
          {day !== null && rows.ofDay.length > 0 && (
            <h3 className="text-secondary text-muted">From this note</h3>
          )}
          {list(fromNote, true)}
        </Stack>
      )}
      {rows.completed.length > 0 && (
        <div>
          <Button
            variant="ghost"
            size="compact"
            aria-expanded={showCompleted}
            onClick={() => setShowCompleted(!showCompleted)}
          >
            {showCompleted
              ? 'Hide completed'
              : `Show ${String(rows.completed.length)} completed`}
          </Button>
        </div>
      )}
      {day !== null && rows.ofDay.length > 0 && (
        <Stack gap={1}>
          <h3 className="text-secondary text-muted">
            {day === today ? 'Today' : 'Due ' + dayLabel(day)}
          </h3>
          {list(rows.ofDay.slice(0, dayLimit), false)}
          {rows.ofDay.length > dayLimit && (
            <Link
              to={`/w/${workspaceId}/tasks/${day > today ? 'upcoming' : 'today'}`}
              className={`self-start rounded-sm text-secondary text-accent underline ${focusOutline}`}
            >
              Show all {rows.ofDay.length}
            </Link>
          )}
        </Stack>
      )}
      {!readOnly && fromNote.length === 0 && rows.ofDay.length === 0 && (
        <p className="text-secondary text-muted coarse:hidden">
          Cmd or Ctrl + Shift + Enter makes a task from the line with the
          cursor.
        </p>
      )}
      <p role="status" className="text-secondary text-muted empty:hidden">
        {message}
      </p>
    </Stack>
  );
}

function AddNoteTask({ add }: { add: (text: string) => Promise<boolean> }) {
  const id = useId();
  const [text, setText] = useState('');
  const busy = useRef(false);
  async function submit() {
    if (busy.current || !text.trim()) return;
    busy.current = true;
    const saved = await add(text);
    busy.current = false;
    // Words that the person typed during the save stay in the field.
    if (saved) setText((current) => (current === text ? '' : current));
  }
  return (
    <TextField
      id={id}
      label="Add a task to this note"
      hideLabel
      placeholder="Add a task"
      value={text}
      autoComplete="off"
      onChange={setText}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        void submit();
      }}
    />
  );
}
