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
import {
  onSecondDayNotes,
  storedSecondDayNotes,
} from '../lib/second-day-record.ts';
import { useReturnedNotes } from './use-returned-notes.ts';
import { useWorkspaceRoleChange } from './workspace-role-change.ts';

type ToastsProps = {
  readonly workspaceId: string;
  readonly lost: LostWords | null;
  readonly dayNotes: string;
  readonly dismissRoleChange: (() => void) | undefined;
  readonly returned: ReturnType<typeof useReturnedNotes>;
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
  const returned = useReturnedNotes(workspaceId);
  const dayNotes = useSyncExternalStore(onSecondDayNotes, () =>
    storedSecondDayNotes(accountId ?? '', workspaceId),
  );
  if (
    !joined &&
    !changed.visible &&
    recoveryNotice == null &&
    returned.count === 0 &&
    lost === null &&
    dayNotes === ''
  )
    return null;
  return (
    <Suspense>
      <Toasts
        workspaceId={workspaceId}
        lost={lost}
        dayNotes={dayNotes}
        dismissRoleChange={changed.visible ? changed.dismiss : undefined}
        returned={returned}
      />
    </Suspense>
  );
}
