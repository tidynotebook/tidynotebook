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
  leaveNoteTyping,
  onNoteTyping,
  strandedWords,
} from '../lib/note-typing.ts';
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
  const joined =
    state !== null && typeof state === 'object' && 'joinedWorkspace' in state;
  const changed = useWorkspaceRoleChange(workspaceId);
  const stranded = useSyncExternalStore(onNoteTyping, strandedWords);
  useEffect(() => leaveNoteTyping(pathname), [pathname]);
  if (
    !joined &&
    !changed.visible &&
    recoveryNotice == null &&
    stranded === null
  )
    return null;
  return (
    <Suspense>
      <Toasts
        workspaceId={workspaceId}
        stranded={stranded}
        dismissRoleChange={changed.visible ? changed.dismiss : undefined}
      />
    </Suspense>
  );
}
