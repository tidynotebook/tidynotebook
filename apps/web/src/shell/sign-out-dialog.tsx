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
import { problemMessage } from '../app/problem-message.ts';
import { useLocalStore } from '../app/store.ts';
import { useSession } from '../app/session.ts';
import { keepNoteTypingOf } from '../lib/note-typing.ts';
import type { WaitingWork } from '../lib/waiting-words.ts';
import {
  signOut as endSession,
  revokeSessionViaClient,
} from '../pwa/sign-out.ts';

/** What Sign out found waiting on this device. */
export type Waiting = Exclude<WaitingWork, 'none'>;

/** The text of the confirmation for each state of the waiting saves. */
const questions: Record<Waiting, string> = {
  unsent:
    'Some changes are only on this device. Keep them here for the next sign-in, or remove them now.',
  shared:
    'An item from another app waits on this device and is not in a note yet. Keep it here for your next sign-in, or remove it now.',
  unwritten:
    'This device did not store the last words of the open note yet. A sign-out can remove them. Copy them to a safe place first.',
  unknown:
    'This device cannot say what is still waiting to reach the server. Sign out keeps your work on this device.',
};

const signOutLabels: Record<Waiting, string> = {
  unsent: 'Sign out and keep them',
  shared: 'Sign out and keep it',
  unwritten: 'Sign out anyway',
  unknown: 'Sign out',
};

/** Asks how to sign out while saves wait, then signs out. */
export function SignOutDialog({
  workspaceId,
  waiting,
  sharedToo,
  onClose,
}: {
  readonly workspaceId: string;
  readonly waiting: Waiting;
  /** An item from another app waits besides the other work. */
  readonly sharedToo: boolean;
  readonly onClose: () => void;
}): ReactNode {
  const session = useSession();
  const store = useLocalStore();
  const [problem, setProblem] = useState('');
  const titleId = useId();
  const accountId = session.account?.accountId ?? null;

  /**
   * Ends the session on this device. `discard` removes the work that never
   * reached the server; without it the work waits for the next sign-in.
   */
  function finish(discard: boolean): void {
    setProblem('');
    const activeStore = store.store;
    if (!discard || activeStore === null || accountId === null) {
      onClose();
      void session.signOut();
      return;
    }
    const online = typeof navigator === 'undefined' ? true : navigator.onLine;
    void endSession(
      activeStore,
      accountId,
      [workspaceId],
      online,
      true,
      revokeSessionViaClient,
    )
      .then(() => {
        onClose();
        keepNoteTypingOf(null);
        session.refresh();
      })
      .catch((failure: unknown) => {
        setProblem(problemMessage(failure));
      });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Sign out?"
      titleId={titleId}
      width="small"
      align="center"
    >
      <DialogBody>
        <p className="m-0 text-body text-strong">{questions[waiting]}</p>
        {waiting === 'unsent' && sharedToo ? (
          <p className="m-0 text-body text-strong">
            This is also for an item from another app that is not in a note yet.
          </p>
        ) : null}
        {problem === '' ? null : <Notice tone="problem" message={problem} />}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        {waiting === 'unsent' || waiting === 'shared' ? (
          <Button
            variant="secondary"
            tone="danger"
            onClick={() => {
              finish(true);
            }}
          >
            Remove and sign out
          </Button>
        ) : null}
        <Button
          variant={waiting === 'unwritten' ? 'secondary' : 'primary'}
          {...(waiting === 'unwritten' ? { tone: 'danger' } : {})}
          onClick={() => {
            finish(false);
          }}
        >
          {signOutLabels[waiting]}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
