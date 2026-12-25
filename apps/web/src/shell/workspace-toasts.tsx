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
import {
  keepLostWordsOf,
  leaveNoteTyping,
  onNoteTyping,
  stopNoteTyping,
  lostWords,
  type LostWords,
} from '../lib/note-typing.ts';
import { useWorkspaceRoleChange } from './workspace-role-change.ts';

type ToastsProps = {
  readonly workspaceId: string;
  readonly lost: LostWords | null;
  readonly dismissRoleChange: (() => void) | undefined;
};

/** The words of a person must show when the code of the messages is missing. */
function PlainWords({ lost }: ToastsProps): ReactNode {
  return lost === null ? null : (
    <p role="alert">{`${lost.problem} ${lost.words}`}</p>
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
  const state: unknown = location.state;
  const joined =
    state !== null && typeof state === 'object' && 'joinedWorkspace' in state;
  const changed = useWorkspaceRoleChange(workspaceId);
  const lost = useSyncExternalStore(onNoteTyping, () =>
    lostWords({ accountId, workspaceId }),
  );
  useEffect(() => keepLostWordsOf(accountId), [accountId]);
  useEffect(leaveNoteTyping, [location.key]);
  useEffect(() => stopNoteTyping, []);
  if (!joined && !changed.visible && recoveryNotice == null && lost === null)
    return null;
  return (
    <Suspense>
      <Toasts
        workspaceId={workspaceId}
        lost={lost}
        dismissRoleChange={changed.visible ? changed.dismiss : undefined}
      />
    </Suspense>
  );
}
