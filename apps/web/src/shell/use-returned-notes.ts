import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useSession } from '../app/session.ts';
import { useMayWrite } from '../app/waiting-words.ts';
import {
  claimReturnedNotes,
  forgetReturnedNotes,
  onReturnedNotes,
  returnedCount,
  type ReturnedWork,
} from '../lib/returned-notes.ts';

/** The work of the open workspace that this device sends again. */
export function useReturnedNotes(workspaceId: string): {
  readonly work: ReturnedWork;
  readonly dismiss: () => void;
} {
  const accountId = useSession().account?.accountId ?? null;
  const mayWrite = useMayWrite(workspaceId);
  const place = useMemo(
    () => (accountId === null || !mayWrite ? null : { accountId, workspaceId }),
    [accountId, mayWrite, workspaceId],
  );
  useEffect(() => {
    if (place === null) return;
    const claim = (): void => {
      if (document.visibilityState === 'visible') claimReturnedNotes(place);
    };
    claim();
    return onReturnedNotes(claim);
  }, [place]);
  const notes = useSyncExternalStore(onReturnedNotes, () =>
    place === null ? 0 : returnedCount(place, 'notes'),
  );
  const tasks = useSyncExternalStore(onReturnedNotes, () =>
    place === null ? 0 : returnedCount(place, 'tasks'),
  );
  const kept = useSyncExternalStore(onReturnedNotes, () =>
    place === null ? 0 : returnedCount(place, 'kept'),
  );
  const dismiss = useCallback(() => {
    if (place !== null) forgetReturnedNotes(place);
  }, [place]);
  return { work: { notes, tasks, kept }, dismiss };
}
