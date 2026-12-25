import { useCallback, useEffect, useState } from 'react';
import { listSessions, type AccountSession } from '@tidynotebook/api-client';
import { problemMessage } from '../../app/problem-message.ts';
import type { ListLoad } from './load-problem.tsx';

/** How far the list of sessions got. */
type SessionsState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed'; readonly message: string }
  | { readonly kind: 'ready'; readonly sessions: readonly AccountSession[] };

/** The devices that are signed in to this account. */
export function useSessions(): {
  readonly state: SessionsState;
  readonly load: ListLoad;
  /** Reads the list again, and shows the present list until the answer. */
  readonly refresh: () => void;
  /** Reads the list again after a failure. */
  readonly readAgain: () => void;
} {
  const [state, setState] = useState<SessionsState>({ kind: 'loading' });
  const [generation, setGeneration] = useState(0);
  const refresh = useCallback(() => setGeneration((value) => value + 1), []);

  useEffect(() => {
    let cancelled = false;
    void listSessions().then(({ data, error }) => {
      if (cancelled) return;
      setState(
        data === undefined
          ? { kind: 'failed', message: problemMessage(error) }
          : { kind: 'ready', sessions: data.sessions },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [generation]);

  const readAgain = useCallback(() => {
    setState({ kind: 'loading' });
    refresh();
  }, [refresh]);
  const load = {
    message: state.kind === 'failed' ? state.message : '',
    waits: state.kind === 'loading',
  };
  return { state, load, refresh, readAgain };
}
