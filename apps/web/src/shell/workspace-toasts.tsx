import {
  lazy,
  Suspense,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useLocation } from 'react-router';
import { useSession } from '../app/session.ts';
import { useWorkspace } from '../app/workspace.ts';
import { leaveComingTask } from '../features/tasks/coming-task.ts';
import {
  onStrandedTasks,
  strandedTasks,
  wordsOfTasks,
  type UnsavedTask,
} from '../features/tasks/unsaved-tasks.ts';
import {
  keepLostWordsOf,
  leaveNoteTyping,
  onNoteTyping,
  stopNoteTyping,
  lostWords,
  type LostWords,
} from '../lib/note-typing.ts';
import { lostSettings, onLostSettings } from '../lib/lost-setting.ts';
import { hasReturnedWork } from '../lib/returned-notes.ts';
import {
  onSecondDayNotes,
  storedSecondDayNotes,
} from '../lib/second-day-record.ts';
import { useReturnedNotes } from './use-returned-notes.ts';
import { useWorkspaceRoleChange } from './workspace-role-change.ts';

type ToastsProps = {
  readonly workspaceId: string;
  readonly lost: LostWords | null;
  readonly tasks: readonly UnsavedTask[];
  readonly setting: string;
  readonly dayNotes: string;
  readonly dismissRoleChange: (() => void) | undefined;
  readonly returned: ReturnType<typeof useReturnedNotes>;
};

/** The words of a person must show when the code of the messages is missing. */
function PlainWords({ lost, tasks, setting }: ToastsProps): ReactNode {
  return (
    <>
      {lost === null ? null : (
        <p role="alert">{`${lost.problem} ${lost.words}`}</p>
      )}
      {tasks.length === 0 ? null : (
        <p role="alert">{`Not saved: ${wordsOfTasks(tasks)}`}</p>
      )}
      {setting === '' ? null : <p role="alert">{`Not saved: ${setting}`}</p>}
    </>
  );
}

const Toasts = lazy(async () => ({
  default: await import('./workspace-toasts-view.tsx').then(
    (view) => view.WorkspaceToastsView,
    () => PlainWords,
  ),
}));

export function WorkspaceToasts({
  workspaceId,
}: {
  readonly workspaceId: string;
}): ReactNode {
  const { recoveryNotice } = useWorkspace();
  const location = useLocation();
  const accountId = useSession().account?.accountId ?? null;
  const { pathname } = location;
  const state: unknown = location.state;
  useEffect(() => leaveComingTask(pathname), [pathname]);
  const unsaved = useSyncExternalStore(onStrandedTasks, strandedTasks);
  const joined =
    state !== null && typeof state === 'object' && 'joinedWorkspace' in state;
  const changed = useWorkspaceRoleChange(workspaceId);
  const lost = useSyncExternalStore(onNoteTyping, () =>
    lostWords({ accountId, workspaceId }),
  );
  useEffect(() => keepLostWordsOf(accountId), [accountId]);
  useEffect(leaveNoteTyping, [location.key]);
  useEffect(() => stopNoteTyping, []);
  const returned = useReturnedNotes(workspaceId);
  const tasks = unsaved.filter(
    (task) => task.accountId === accountId && task.workspaceId === workspaceId,
  );
  const setting = useSyncExternalStore(onLostSettings, () =>
    lostSettings(accountId),
  );
  const dayNotes = useSyncExternalStore(onSecondDayNotes, () =>
    storedSecondDayNotes(accountId ?? '', workspaceId),
  );
  if (
    !joined &&
    !changed.visible &&
    tasks.length === 0 &&
    recoveryNotice == null &&
    !hasReturnedWork(returned.work) &&
    lost === null &&
    setting === '' &&
    dayNotes === ''
  )
    return null;
  return (
    <Suspense>
      <Toasts
        workspaceId={workspaceId}
        lost={lost}
        tasks={tasks}
        setting={setting}
        dayNotes={dayNotes}
        dismissRoleChange={changed.visible ? changed.dismiss : undefined}
        returned={returned}
      />
    </Suspense>
  );
}
