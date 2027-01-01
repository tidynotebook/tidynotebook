import { useCallback, useEffect, useState } from 'react';
import type { LegalDocuments } from '@tidynotebook/api-client';
import { endsAccount } from '../../app/kept-account.ts';
import { problemMessage } from '../../app/problem-message.ts';
import {
  keepSetupStatus,
  knownSetupStatus,
  readSetupStatus,
} from '../../lib/sign-in-start.ts';

/** How far the setup status call got. */
type SetupStatus =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'unreachable';
      readonly message: string;
      /** Whether the page asks again now. */
      readonly reading: boolean;
    }
  /** True when the owner account of this installation already exists. */
  | {
      readonly kind: 'ready';
      readonly initialized: boolean;
      /** Whether setup asks for the code from the log of the server. */
      readonly setupCodeRequired: boolean;
      /** Whether a person can ask for an account. */
      readonly openRegistration: boolean;
      /** Whether a person can reset a password by mail. */
      readonly passwordReset: boolean;
      /** The terms and the privacy notice, or `null`. */
      readonly legalDocuments: LegalDocuments | null;
      /** Whether the page offers **Continue with Google**. */
      readonly googleSignIn: boolean;
      /** The client ID of the Google account button, or `null`. */
      readonly googleAccountButton: string | null;
    };

/**
 * What the sign-in page offers. It reads again when the connection is back.
 *
 * A form that shows from the answer of an earlier page stays when the new read
 * fails, because a person can use it already and its submit has an error of
 * its own. While a session still ends, nobody can sign in, so no form shows.
 */
export function useSetupStatus(): {
  readonly status: SetupStatus;
  readonly readAgain: () => void;
} {
  const [status, setStatus] = useState<SetupStatus>(() => {
    const known = endsAccount() ? null : knownSetupStatus();
    return known === null ? { kind: 'loading' } : { kind: 'ready', ...known };
  });
  const [attempt, setAttempt] = useState(0);
  const readAgain = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    let cancelled = false;
    if (attempt > 0)
      setStatus((shown) =>
        shown.kind === 'unreachable'
          ? { ...shown, reading: true }
          : { kind: 'loading' },
      );
    void readSetupStatus().then((result) => {
      if (cancelled) return;
      if (result.error !== undefined || result.data === undefined) {
        const message = endsAccount()
          ? 'The server did not end the last session yet, so nobody can sign in here. Check your connection, then try again.'
          : result.response === undefined
            ? 'The server could not be reached. Check your connection.'
            : problemMessage(result.error);
        setStatus((shown) =>
          shown.kind === 'ready'
            ? shown
            : { kind: 'unreachable', message, reading: false },
        );
        return;
      }
      keepSetupStatus(result.data);
      setStatus({ kind: 'ready', ...result.data });
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const unreachable = status.kind === 'unreachable';
  useEffect(() => {
    if (!unreachable) return;
    window.addEventListener('online', readAgain);
    return () => window.removeEventListener('online', readAgain);
  }, [unreachable, readAgain]);

  return { status, readAgain };
}
