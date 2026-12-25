import { useCallback, useSyncExternalStore } from 'react';
import { useSession } from '../app/session.ts';
import { useMayWrite } from '../app/waiting-words.ts';
import {
  forgetReturnedNotes,
  onReturnedNotes,
  returnedNotes,
} from '../lib/returned-notes.ts';

/** The notes of the open workspace that this device sends again. */
export function useReturnedNotes(workspaceId: string): {
  readonly count: number;
  readonly dismiss: () => void;
} {
  const accountId = useSession().account?.accountId ?? null;
  const mayWrite = useMayWrite(workspaceId);
  const count = useSyncExternalStore(onReturnedNotes, () =>
    accountId === null || !mayWrite ? 0 : returnedNotes(accountId, workspaceId),
  );
  const dismiss = useCallback(() => {
    if (accountId !== null) forgetReturnedNotes(accountId, workspaceId);
  }, [accountId, workspaceId]);
  return { count, dismiss };
}
