import {
  lazy,
  Suspense,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useLocation } from 'react-router';
import { useWorkspace } from '../app/workspace.ts';
import {
  leaveComingTask,
  onStrandedTask,
  strandedTask,
} from '../features/tasks/coming-task.ts';
import { useSession } from '../app/session.ts';
import {
  onSecondDayNotes,
  storedSecondDayNotes,
} from '../lib/second-day-record.ts';
import { useReturnedNotes } from './use-returned-notes.ts';
import { useWorkspaceRoleChange } from './workspace-role-change.ts';

const Toasts = lazy(async () => ({
  default: (await import('./workspace-toasts-view.tsx')).WorkspaceToastsView,
}));

export function WorkspaceToasts({
  workspaceId,
}: {
  readonly workspaceId: string;
}): ReactNode {
  const { recoveryNotice } = useWorkspace();
  const location = useLocation();
  const { pathname } = location;
  const state: unknown = location.state;
  useEffect(() => leaveComingTask(pathname), [pathname]);
  const task = useSyncExternalStore(onStrandedTask, strandedTask);
  const joined =
    state !== null && typeof state === 'object' && 'joinedWorkspace' in state;
  const changed = useWorkspaceRoleChange(workspaceId);
  const returned = useReturnedNotes(workspaceId);
  const accountId = useSession().account?.accountId ?? '';
  const dayNotes = useSyncExternalStore(onSecondDayNotes, () =>
    storedSecondDayNotes(accountId, workspaceId),
  );
  if (
    !joined &&
    !changed.visible &&
    !task &&
    recoveryNotice == null &&
    returned.count === 0 &&
    dayNotes === ''
  )
    return null;
  return (
    <Suspense>
      <Toasts
        workspaceId={workspaceId}
        task={task}
        dayNotes={dayNotes}
        dismissRoleChange={changed.visible ? changed.dismiss : undefined}
        returned={returned}
      />
    </Suspense>
  );
}
