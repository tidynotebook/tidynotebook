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
  keepNoteTypingOf,
  leaveNoteTyping,
  onNoteTyping,
  strandedWords,
  type StrandedWords,
} from '../lib/note-typing.ts';
import { useWorkspaceRoleChange } from './workspace-role-change.ts';

type ToastsProps = {
  readonly workspaceId: string;
  readonly stranded: StrandedWords | null;
  readonly dismissRoleChange: (() => void) | undefined;
};

/** The words of a person must show when the code of the messages is missing. */
function PlainWords({ stranded }: ToastsProps): ReactNode {
  return stranded === null ? null : (
    <p role="alert">{`${stranded.problem} ${stranded.words}`}</p>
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
  const { key, pathname } = location;
  const accountId = useSession().account?.accountId ?? null;
  const state: unknown = location.state;
  const joined =
    state !== null && typeof state === 'object' && 'joinedWorkspace' in state;
  const changed = useWorkspaceRoleChange(workspaceId);
  const stranded = useSyncExternalStore(onNoteTyping, () =>
    strandedWords({ accountId, workspaceId }),
  );
  useEffect(() => keepNoteTypingOf(accountId), [accountId]);
  useEffect(() => leaveNoteTyping(pathname), [key, pathname]);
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
