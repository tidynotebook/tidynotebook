import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useSession } from '../app/session.ts';
import { useMayWrite } from '../app/waiting-words.ts';
import {
  claimReturnedNotes,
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
  const count = useSyncExternalStore(onReturnedNotes, () =>
    place === null ? 0 : returnedNotes(place),
  );
  const dismiss = useCallback(() => {
    if (place !== null) forgetReturnedNotes(place);
  }, [place]);
  return { count, dismiss };
}
