import { useEffect, useMemo, useRef, useState } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { createCoalescedRead } from '../lib/coalesced-read.ts';
import { onPageReturn } from '../lib/page-return.ts';
import { noticeNeedsConsent } from '../lib/sync-state.ts';
import type { SyncSession } from '../pwa/sync-session.ts';
import type { TabNotices } from '../pwa/notices.ts';
import { hearWithWords } from './hear-waiting-words.ts';

/**
 * Drains every workspace of the account that still holds queued work.
 *
 * A save is durable when it reaches the local store and it reaches the server
 * when the engine of its workspace sends it. A person who writes in one
 * workspace and switches to another must not leave that save on the device,
 * so an engine keeps running for every workspace with a queue until the queue
 * drains.
 *
 * The open workspace is excluded here, because `useWorkspaceSync` already
 * serves it. That is the one rule this hook has to hold: two engines on one
 * workspace in one tab would both submit its queue. The shell states what it
 * opened through the notices. A page with no shell opened nothing, so this
 * hook then serves every workspace, also the one that the person read last.
 * Such a tab can hold the lease while another tab waits for it.
 *
 * The engine also sends the words that wait with no version, because the tab
 * that shows the workspace can be another one that never holds the lease.
 *
 * A background engine is quiet. It announces nothing to the person, because
 * the sidebar speaks about the workspace that is open.
 */
export function useBackgroundSync(
  store: LocalStore | null,
  accountId: string | null,
  syncSession: SyncSession,
  notices: TabNotices | null,
  recheckAccount: () => void,
  mayWrite: (workspaceId: string) => boolean | undefined,
): void {
  const mayWriteNow = useRef(mayWrite);
  mayWriteNow.current = mayWrite;
  const [queued, setQueued] = useState<readonly string[]>([]);
  const [served, setServed] = useState<readonly string[]>([]);
  const [opened, setOpened] = useState<string | null>(null);

  // The workspaces that other tabs read, which this tab serves while it
  // holds the lease.
  useEffect(() => {
    if (notices === null) {
      setServed([]);
      setOpened(null);
      return;
    }
    const read = (): void => {
      setServed(notices.served());
      setOpened(notices.opened());
    };
    read();
    return notices.onServed(read);
  }, [notices]);

  useEffect(() => {
    notices?.queued(queued);
  }, [notices, queued]);

  // Which workspaces hold work. The local store publishes a queue change on
  // every enqueue and every acknowledgment, so the set follows the queue
  // without a poll of its own.
  useEffect(() => {
    if (store === null || accountId === null) {
      setQueued([]);
      return;
    }
    const activeStore = store;
    const activeAccount = accountId;
    let cancelled = false;
    // A queue that cannot be read changes nothing the person can act on. The
    // open workspace reports a real storage failure already.
    const read = createCoalescedRead(async () => {
      const workspaces = await activeStore.queuedWorkspaces(activeAccount);
      if (cancelled) return;
      // The identity of the array decides whether the engines below are torn
      // down, so an unchanged set keeps the running engines alive.
      setQueued((current) =>
        current.length === workspaces.length &&
        current.every((id) => workspaces.includes(id))
          ? current
          : workspaces,
      );
    });
    const unsubscribe = activeStore.subscribe((change) => {
      if (
        change.accountId === activeAccount &&
        (change.kind === 'queue' || change.kind === 'reset')
      )
        read.ask();
    });
    read.ask();
    return () => {
      cancelled = true;
      read.stop();
      unsubscribe();
    };
  }, [store, accountId]);

  const background = useMemo(
    () =>
      [...new Set([...queued, ...served])].filter(
        (workspaceId) => workspaceId !== opened,
      ),
    [queued, served, opened],
  );
  // The joined key and not the array, so a re-read that answers the same set
  // does not stop and start every engine.
  const backgroundKey = background.join(' ');

  useEffect(() => {
    if (
      store === null ||
      accountId === null ||
      notices === null ||
      backgroundKey === ''
    )
      return;
    const controller = new AbortController();
    const runs = backgroundKey.split(' ').map((workspaceId) => {
      const hearWords = hearWithWords(
        store,
        { accountId, workspaceId },
        {
          gate: notices.gate,
          mayWrite: () => mayWriteNow.current(workspaceId) === true,
          signal: controller.signal,
          isOpen: false,
        },
      );
      const engine = notices.createEngine(store, accountId, workspaceId, {
        // A background engine says nothing. The person is reading another
        // workspace, and a sentence about this one would name a note they
        // cannot see. A missing consent stops every workspace, and this tab
        // can be the only one that sends, so the account is read again.
        announce: (notice) => {
          if (noticeNeedsConsent(notice)) recheckAccount();
          // Another tab can have the session of another account, and it waits
          // for the lease. With a shell, its engine tells the person first.
          else if (notice.kind === 'paused' && notices.opened() === null)
            void notices.suspend();
          hearWords(notice);
        },
        ownerId: syncSession.ownerId,
        lease: notices.gate,
        interval: notices.interval,
        mayWrite: () => mayWriteNow.current(workspaceId),
        watchReturn: onPageReturn,
      });
      const unregisterWake = notices.register(workspaceId, () => {
        engine.requestSync();
      });
      const finished = engine
        .run(controller.signal)
        .catch(() => {
          // The workspace keeps its queue and the next pass tries again. The
          // work is durable in the local store either way.
        })
        .finally(unregisterWake);
      return { workspaceId, engine, finished };
    });
    // The shell starts its own engine right after it states what it opened, so
    // the engine here stops at once and not at the next render.
    const stopListening = notices.onServed(() => {
      for (const run of runs)
        if (run.workspaceId === notices.opened()) run.engine.stop();
    });
    // Another tab can add the save, and the rest of an engine can last minutes.
    const unsubscribe = store.subscribe((change) => {
      if (change.accountId !== accountId || change.kind !== 'queue') return;
      if (change.sending === true) return;
      for (const run of runs)
        if (run.workspaceId === change.workspaceId) run.engine.requestSync();
    });
    const unregister = syncSession.register({
      stop: () => {
        controller.abort();
        for (const run of runs) run.engine.stop();
      },
      finished: Promise.all(runs.map((run) => run.finished)).then(
        () => undefined,
      ),
    });
    return () => {
      stopListening();
      unsubscribe();
      unregister();
      controller.abort();
      for (const run of runs) run.engine.stop();
    };
  }, [store, accountId, backgroundKey, syncSession, notices, recheckAccount]);
}
