/**
 * Sign out from the account menu (issue 517, item 10).
 *
 * Sign out is not a section of Settings. The account menu holds it, and it
 * keeps the check of the old section: when saves of this workspace have not
 * reached the server, a confirmation offers to keep them on this device for
 * the next sign-in or to remove them. Words that no save holds yet go to the
 * server first, also from an open note, and the same question follows when some
 * stay. A count that this device cannot read is not a count of zero, so that
 * case asks too and offers only the action that keeps the work. Words that this
 * device could not store ask too, because no sign-out can keep them. The
 * confirmation loads only when needed.
 */
import { Suspense, useCallback, useRef, useState, type ReactNode } from 'react';
import { useLocalStore } from '../app/store.ts';
import { useSession } from '../app/session.ts';
import { useMayWrite } from '../app/waiting-words.ts';
import { noteWordsWait } from '../lib/note-typing.ts';
import type { SignOutCheck } from './sign-out-check.ts';
import { SignOutDialog } from './sign-out-dialog-entry.tsx';

/**
 * Sign out of the account menu: `start` checks the waiting saves and signs
 * out at once when there are none, and `dialog` is the confirmation.
 */
export function useSignOut(workspaceId: string): {
  readonly start: () => void;
  /** Whether `start` still sends the last work or ends the session. */
  readonly busy: boolean;
  readonly dialog: ReactNode;
} {
  const session = useSession();
  const store = useLocalStore();
  const [check, setCheck] = useState<SignOutCheck | null>(null);
  const checking = useRef(false);
  const [busy, setBusy] = useState(false);
  const mayWrite = useMayWrite(workspaceId);
  const accountId = session.account?.accountId ?? null;

  const start = useCallback((): void => {
    const activeStore = store.store;
    if (activeStore === null || accountId === null) {
      void session.signOut();
      return;
    }
    if (checking.current) return;
    checking.current = true;
    setBusy(true);
    const signOut = async (): Promise<void> => {
      const found = await import('./sign-out-check.ts').then(
        ({ checkSignOut }) =>
          checkSignOut(
            activeStore,
            { accountId, workspaceId },
            mayWrite && navigator.onLine,
          ),
        (): SignOutCheck => ({
          waiting: noteWordsWait() ? 'unwritten' : 'unknown',
          sharedToo: false,
        }),
      );
      if (found.waiting === 'none') await session.signOut();
      else setCheck(found);
    };
    void signOut().finally(() => {
      checking.current = false;
      setBusy(false);
    });
  }, [store.store, accountId, workspaceId, session, mayWrite]);

  const dialog =
    check === null || check.waiting === 'none' ? null : (
      <Suspense fallback={null}>
        <SignOutDialog
          workspaceId={workspaceId}
          waiting={check.waiting}
          sharedToo={check.sharedToo}
          onClose={() => {
            setCheck(null);
          }}
        />
      </Suspense>
    );

  return { start, busy, dialog };
}
