/** The tasks of the open note, in its side panel. */
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { Link } from 'react-router';
import {
  dailyNoteDate,
  floatingTimeAt,
  formatCalendarDate,
  type Task,
} from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import { Button, Stack, TextField, focusOutline } from '@tidynotebook/ui';
import { useFiles } from '../../shell/files-context.ts';
import { useNow } from '../../shell/now.ts';
import { useDailyNotes } from '../daily-notes/daily-notes-context.ts';
import { TaskCompletionToast } from './completion-toast.tsx';
import { dayLabel } from './date-labels.ts';
import { NoteTaskList } from './note-task-list.tsx';
import { noteTaskAnswer, noteTaskRows } from './note-task-rows.ts';
import {
  NoTasks,
  NoteTasksHint,
  NoteTasksLoading,
} from './note-tasks-loading.tsx';
import { useMakeNoteTasks } from './use-make-note-tasks.ts';
import { useNoteCompletion } from './use-note-completion.ts';
import { useTasks } from './use-tasks.ts';

/** The list of the day stays short beside the note. */
const dayLimit = 8;

/**
 * The day of a daily note, which also lists the tasks of that day. The path
 * and the settings tell it, so it is not known before both are there.
 */
function useNoteDay(fileId: string) {
  const { notes, loading } = useFiles();
  const { settings } = useDailyNotes();
  const path = notes.find((note) => note.fileId === fileId)?.path;
  const date =
    path !== undefined && settings.status === 'ready'
      ? dailyNoteDate(path, settings.settings)
      : null;
  return {
    day: date && formatCalendarDate(date),
    isKnown: settings.status !== 'loading' && (path !== undefined || !loading),
  };
}

export function NoteTasks({
  store,
  workspaceId,
  fileId,
  isLate,
  onRead,
}: {
  readonly store: LocalStore;
  readonly workspaceId: string;
  readonly fileId: string;
  /** Whether the side panel no longer waits for the day of the note. */
  readonly isLate: boolean;
  /** Runs when the rows of the note are known. */
  readonly onRead: () => void;
}) {
  const view = useTasks(workspaceId);
  const now = useNow();
  const { day, isKnown: isDayKnown } = useNoteDay(fileId);
  const make = useMakeNoteTasks(store, workspaceId, fileId);
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const [showCompleted, setShowCompleted] = useState(false);
  const [message, setMessage] = useState('');
  const completion = useNoteCompletion(store, workspaceId, view, () =>
    setMessage('The task change could not be saved on this device.'),
  );
  const { account, role } = view;
  const { isRead, isKnown } = noteTaskAnswer({
    ...view,
    canWait: !isDayKnown && !isLate,
  });
  useLayoutEffect(() => {
    if (isRead) onRead();
  }, [isRead, onRead]);
  if (!account || !role) return <NoteTasksLoading readOnly={false} />;
  const readOnly = role === 'viewer';
  const today = floatingTimeAt(now, view.zone).date;
  const rows = noteTaskRows(completion.tasks, { fileId, day, today, kept });
  const list = (tasks: readonly Task[], fromNote: boolean) => (
    <NoteTaskList
      tasks={tasks}
      fromNote={fromNote}
      view={view}
      now={now}
      workspaceId={workspaceId}
      completion={completion}
      changing={(id) => {
        setMessage('');
        setKept((ids) => new Set(ids).add(id));
      }}
    />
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
          <NoTasks loading={!isKnown} />
        )
      ) : (
        <AddNoteTask
          add={async (text) => {
            const made = await make([{ text, fragment: '' }]);
            if (!made) return false;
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
        <NoteTasksHint loading={!isRead} />
      )}
      <p role="status" className="text-secondary text-muted empty:hidden">
        {message}
      </p>
      <TaskCompletionToast feedback={completion.feedback} />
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
