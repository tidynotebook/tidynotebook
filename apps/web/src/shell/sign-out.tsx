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
import { taskWordsWait } from '../features/tasks/coming-task.ts';
import { noteWordsWait } from '../lib/note-typing.ts';
import { hasUnwrittenWords, saveOpenNotes } from '../lib/save-open-notes.ts';
import {
  findWaitingWork,
  settleLimitMs,
  within,
  type WaitingWork,
} from '../lib/waiting-words.ts';
import type { Besides } from './sign-out-question.ts';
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
  const [waiting, setWaiting] = useState<WaitingWork>('none');
  const [besides, setBesides] = useState<readonly Besides[]>([]);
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
      const startedAt = performance.now();
      const { imageQueue } = await import('../features/editor/image-queue.ts');
      const found = await findWaitingWork(
        activeStore,
        { accountId, workspaceId },
        mayWrite && navigator.onLine,
        {
          save: saveOpenNotes,
          unwritten: () =>
            hasUnwrittenWords() || taskWordsWait() || noteWordsWait(),
          images: imageQueue,
        },
      );
      const shared = await import('../pwa/shared-items.ts')
        .then((items) => items.sharedItemWaits(accountId))
        .catch(() => false);
      const others: Besides[] = shared ? ['shared'] : [];
      if (imageQueue.waitsFor(accountId)) {
        const left = settleLimitMs - (performance.now() - startedAt);
        const keeps = await within(left, imageQueue.keeps(accountId), false);
        others.unshift(keeps ? 'image' : 'unkept');
      }
      setBesides(others);
      const [other] = others;
      const hasWords = await import('../lib/task-words.ts')
        .then((words) => words.hasTaskWords(accountId))
        .catch(() => false);
      if (found !== 'none') setWaiting(found);
      else if (hasWords) setWaiting('unsent');
      else if (other !== undefined) setWaiting(other);
      else await session.signOut();
    };
    void signOut().finally(() => {
      checking.current = false;
      setBusy(false);
    });
  }, [store.store, accountId, workspaceId, session, mayWrite]);

  const dialog =
    waiting === 'none' ? null : (
      <Suspense fallback={null}>
        <SignOutDialog
          waiting={waiting}
          besides={besides}
          onClose={() => {
            setWaiting('none');
          }}
        />
      </Suspense>
    );

  return { start, busy, dialog };
}
