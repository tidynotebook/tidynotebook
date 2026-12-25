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
import { imageQueue } from '../features/editor/image-queue.ts';
import {
  signOut as endSession,
  revokeSessionViaClient,
} from '../pwa/sign-out.ts';
import {
  signOutQuestion,
  type Besides,
  type Waiting,
} from './sign-out-question.ts';

/** Asks how to sign out while saves wait, then signs out. */
export function SignOutDialog({
  workspaceId,
  waiting,
  besides,
  onClose,
}: {
  readonly workspaceId: string;
  readonly waiting: Waiting;
  readonly besides: readonly Besides[];
  readonly onClose: () => void;
}): ReactNode {
  const session = useSession();
  const store = useLocalStore();
  const [problem, setProblem] = useState('');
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
      .then(async () => {
        await imageQueue.removeAccount(accountId);
        onClose();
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
        {lines.map((line) => (
          <p key={line} className="m-0 text-body text-strong">
            {line}
          </p>
        ))}
        {problem === '' ? null : <Notice tone="problem" message={problem} />}
      </DialogBody>
      <DialogFooter fullSecondary>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        {canRemove ? (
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
          variant={losesWork ? 'secondary' : 'primary'}
          {...(losesWork ? { tone: 'danger' } : {})}
          onClick={() => {
            finish(false);
          }}
        >
          {label}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
