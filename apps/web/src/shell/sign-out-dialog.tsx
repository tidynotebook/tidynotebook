/**
 * The confirmation of Sign out when saves wait on this device (issue 517,
 * item 10). It loads only when the account menu needs it.
 */
import { useId, useState, type ReactNode } from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  Notice,
} from '@tidynotebook/ui';
import { useLocalStore } from '../app/store.ts';
import { useSession } from '../app/session.ts';
import { signOutRemovingWork } from '../pwa/sign-out.ts';
import {
  removalRefused,
  signOutQuestion,
  type Besides,
  type Waiting,
} from './sign-out-question.ts';

/** Asks how to sign out while saves wait, then signs out. */
export function SignOutDialog({
  waiting,
  besides,
  onClose,
}: {
  readonly waiting: Waiting;
  readonly besides: readonly Besides[];
  readonly onClose: () => void;
}): ReactNode {
  const session = useSession();
  const store = useLocalStore();
  /** How many times the browser refused to remove a part of the data. */
  const [refusals, setRefusals] = useState(0);
  const isRefused = refusals > 0;
  const titleId = useId();
  const accountId = session.account?.accountId ?? null;
  const { lines, canRemove, losesWork, label } = signOutQuestion(
    waiting,
    besides,
  );

  /**
   * Ends the session on this device. `discard` removes the work that never
   * reached the server; without it the work waits for the next sign-in.
   */
  function finish(discard: boolean): void {
    const activeStore = store.store;
    if (!discard || activeStore === null || accountId === null) {
      onClose();
      void session.signOut();
      return;
    }
    void signOutRemovingWork(activeStore, accountId).then(leave, () => {
      setRefusals((count) => count + 1);
    });
  }

  /** The account is closed, so the page goes to the sign-in. */
  function leave(): void {
    onClose();
    session.refresh();
  }

  return (
    <Dialog
      open
      onClose={isRefused ? leave : onClose}
      title={isRefused ? 'Signed out' : 'Sign out?'}
      titleId={titleId}
      width="small"
      align="center"
    >
      <DialogBody>
        {isRefused ? (
          <Notice key={refusals} tone="problem" message={removalRefused} />
        ) : (
          lines.map((line) => (
            <p key={line} className="m-0 text-body text-strong">
              {line}
            </p>
          ))
        )}
      </DialogBody>
      <DialogFooter fullSecondary>
        <Button variant="ghost" onClick={isRefused ? leave : onClose}>
          {isRefused ? 'Close' : 'Cancel'}
        </Button>
        {canRemove ? (
          <Button
            variant="secondary"
            tone="danger"
            onClick={() => {
              finish(true);
            }}
          >
            {isRefused ? 'Try again' : 'Remove and sign out'}
          </Button>
        ) : null}
        {isRefused ? null : (
          <Button
            variant={losesWork ? 'secondary' : 'primary'}
            {...(losesWork ? { tone: 'danger' } : {})}
            onClick={() => {
              finish(false);
            }}
          >
            {label}
          </Button>
        )}
      </DialogFooter>
    </Dialog>
  );
}
