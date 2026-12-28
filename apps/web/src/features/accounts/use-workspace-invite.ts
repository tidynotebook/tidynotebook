import {
  useCallback,
  useEffect,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  getSetupStatus,
  readWorkspaceInvite,
  type LegalDocuments,
  type PendingWorkspaceInvite,
} from '@tidynotebook/api-client';
import { problemMessage } from '../../app/problem-message.ts';
import { useTabNoticeStream } from '../../app/sync.ts';

const returnToken = 'notesapp:workspace-invite-return';

type JoinState =
  | { readonly kind: 'loading' | 'invalid' }
  | {
      readonly kind: 'error';
      readonly message: string;
      /** Whether the page asks again now. */
      readonly reading?: boolean;
    }
  | {
      readonly kind: 'ready';
      readonly invite: PendingWorkspaceInvite;
      readonly documents: LegalDocuments | null;
      readonly trial: number | null;
    };

export function savedToken(): string | null {
  try {
    return sessionStorage.getItem(returnToken);
  } catch {
    return null;
  }
}

export function clearToken(): void {
  try {
    sessionStorage.removeItem(returnToken);
  } catch {
    /* A tab can block storage. */
  }
}

export function keepToken(token: string): void {
  try {
    sessionStorage.setItem(returnToken, token);
  } catch {
    /* The original link still works. */
  }
}

/** Reads the invitation of a link, and reads it again when the account changes. */
export function useWorkspaceInvite(token: string | null): {
  readonly state: JoinState;
  readonly setState: Dispatch<SetStateAction<JoinState>>;
  readonly readAgain: () => void;
} {
  const notices = useTabNoticeStream();
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<JoinState>({ kind: 'loading' });
  const readAgain = useCallback(() => {
    setState((shown) =>
      shown.kind === 'error'
        ? { ...shown, reading: true }
        : { kind: 'loading' },
    );
    setRevision((current) => current + 1);
  }, []);

  useEffect(
    () =>
      notices?.onAccountChanged(() => setRevision((current) => current + 1)),
    [notices],
  );

  useEffect(() => {
    if (token === null) {
      setState({ kind: 'invalid' });
      return;
    }
    let active = true;
    void Promise.all([
      readWorkspaceInvite({ body: { invitation: token } }),
      getSetupStatus(),
    ])
      .then(([link, setup]) => {
        if (!active) return;
        if (link.data !== undefined && setup.data !== undefined) {
          setState({
            kind: 'ready',
            invite: link.data,
            documents: setup.data.legalDocuments,
            trial: setup.data.newAccountTrialSeconds,
          });
        } else if (link.response?.status === 403) {
          clearToken();
          setState({ kind: 'invalid' });
        } else {
          const failed = link.data === undefined ? link : setup;
          setState({
            kind: 'error',
            message:
              failed.response === undefined
                ? 'The server could not be reached. Check your connection.'
                : problemMessage(failed.error),
          });
        }
      })
      .catch(() => {
        if (active)
          setState({
            kind: 'error',
            message: 'The invitation could not load.',
          });
      });
    return () => {
      active = false;
    };
  }, [token, revision]);

  return { state, setState, readAgain };
}
