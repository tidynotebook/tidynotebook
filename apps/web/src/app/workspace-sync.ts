import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  createSyncEngine,
  type LocalStore,
  type SyncNotice,
} from '@tidynotebook/sync';
import { createFocusPass } from '../lib/focus-pass.ts';
import { onPageReturn } from '../lib/page-return.ts';
import {
  checkEnded,
  checkNoticeDelayMs,
  checkStaleAfterMs,
  currentFreshness,
  freshnessOf,
  resumeStartsCheck,
  type Freshness,
} from '../lib/freshness.ts';
import { displayNoteName } from '../lib/note-name.ts';
import {
  noticeNeedsConsent,
  noticeReadsQueue,
  noticeRechecksAccount,
  startingSyncState,
  syncQueueOf,
  syncStateOfNotice,
  syncStateOfQueue,
  syncStateOnline,
  type SyncQueue,
  type SyncState,
} from '../lib/sync-state.ts';
import { SessionContext } from './session-context.ts';
import { type SyncValue, NoticesContext } from './sync-context.ts';
import { useSyncSession } from './sync.ts';

/**
 * Runs the foreground sync engine of the workspace the person is reading.
 *
 * Returns the typed sync state. The engine only announces changes, so the
 * returned state stays until the next announcement. The view selects the
 * sentence from the state; no screen reads engine prose.
 *
 * This is the one engine that speaks to the person. A workspace that is not
 * open drains through `useBackgroundSync` below and says nothing.
 */
export function useWorkspaceSync(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string | null,
): SyncValue {
  const [state, setState] = useState<SyncState>(startingSyncState);
  const [noteName, setNoteName] = useState<string | null>(null);
  const [checkingSince, setCheckingSince] = useState<number | null>(null);
  const [checkShown, setCheckShown] = useState(false);
  const [checkTimedOut, setCheckTimedOut] = useState(false);
  const [currentAt, setCurrentAt] = useState<string | null>(null);
  const [online, setOnline] = useState(
    () => typeof navigator === 'undefined' || navigator.onLine,
  );
  const readCurrent = useRef<() => void>(() => {});
  const syncSession = useSyncSession();
  const notices = useContext(NoticesContext);
  const { recheck: recheckAccount, error: accountProblem } =
    useContext(SessionContext);
  const accountConfirmed = useRef(false);
  accountConfirmed.current = accountProblem === null;
  const wake = useRef<() => void>(() => {});

  useEffect(() => {
    if (
      store === null ||
      accountId === null ||
      workspaceId === null ||
      notices === null
    ) {
      setState(startingSyncState);
      setNoteName(null);
      setCheckingSince(null);
      setCurrentAt(null);
      return;
    }
    const activeStore = store;
    const activeAccount = accountId;
    const activeWorkspace = workspaceId;
    const controller = new AbortController();
    // A cold open and a new workspace show the local copy at once, and they
    // check it against the server before it counts as current.
    setCheckingSince(Date.now());
    setCurrentAt(null);
    const readCurrentAt = (): void => {
      void activeStore
        .readCurrentAt(activeAccount, activeWorkspace)
        .then((at) => {
          if (!controller.signal.aborted) setCurrentAt(at);
        })
        .catch(() => {
          // The check stays open, and the engine reports a storage failure.
        });
    };
    readCurrent.current = readCurrentAt;
    readCurrentAt();
    // The tab that holds the lease reads the feed for this one, and it can
    // rest for minutes on a healthy stream, so the check asks it for a pass.
    notices.requestPull(activeWorkspace);
    // The last queue this hook read. A notice states its state through it at
    // once, so a send of one note never reads as "everything is saved" for
    // a moment while a parked save still waits.
    let queue: SyncQueue | null = null;
    let connectedBefore = false;
    const onNotice = (notice: SyncNotice): void => {
      // A paused session cannot send for this account. The lease goes to a
      // tab that can, so a tab of another account is not kept waiting. Consent
      // belongs to the account, so no other tab can send either.
      if (notice.kind === 'paused' && !noticeNeedsConsent(notice))
        void notices.suspend();
      // A recovered connection clears the account banner of an offline
      // start. A locked refusal also reads the account. The first proof of an
      // engine is no recovery when the server already confirmed the account.
      if (
        noticeRechecksAccount(
          notice,
          !connectedBefore && accountConfirmed.current,
        )
      )
        recheckAccount();
      if (notice.kind === 'connected') connectedBefore = true;
      const next = syncStateOfNotice(notice);
      if (next !== null) {
        setState(queue === null ? next : syncStateOfQueue(next, queue));
        setNoteName(
          next.kind === 'delete-refused' ? displayNoteName(next.path) : null,
        );
      }
      // A send, a refusal, a pull, and a session that serves the engine again
      // each change the queue or prove the connection, and nothing else may
      // announce for a while, so the queue states where the work stands.
      if (noticeReadsQueue(notice)) readQueue();
      if (notice.kind === 'current') readCurrentAt();
    };
    const engine = createSyncEngine(store, accountId, workspaceId, {
      announce: onNotice,
      ownerId: syncSession.ownerId,
      lease: notices.gate,
      interval: notices.interval,
      watchReturn: onPageReturn,
    });
    const requestSync = (): void => {
      engine.requestSync();
    };
    wake.current = requestSync;
    // A notice of this workspace wakes this engine, and the other tabs learn
    // that this tab reads it.
    const unregisterWake = notices.register(workspaceId, requestSync);
    notices.open(workspaceId);
    /**
     * Reports what the queue of this device holds right now.
     *
     * The engine announces only what it did, so a device with nothing to
     * send never reports anything. The queue fills that gap and keeps a
     * quiet state honest: a queued save means a send is in progress, a
     * parked save waits for the person, and an empty queue means everything
     * reached the server.
     */
    const readQueue = (): void => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setState({ kind: 'waiting' });
        return;
      }
      void Promise.all([
        activeStore.pending(activeAccount, activeWorkspace),
        activeStore.tasks.list(activeAccount, activeWorkspace),
      ])
        .then(([entries, tasks]) => {
          if (controller.signal.aborted) return;
          queue = syncQueueOf(
            entries,
            tasks.filter((task) => !task.accepted),
          );
          const read = queue;
          setState((current) => syncStateOfQueue(current, read));
        })
        .catch(() => {
          // A queue that cannot be read changes nothing the person needs to
          // act on; the engine reports a real failure on its own.
        });
    };
    const unsubscribe = store.subscribe((change) => {
      if (
        change.accountId === accountId &&
        change.workspaceId === workspaceId &&
        (change.kind === 'queue' || change.kind === 'reset')
      ) {
        if (change.accessReset === 'viewer') setState(syncStateOnline);
        readQueue();
        requestSync();
      }
    });
    const onOnline = (): void => {
      setOnline(true);
      setState(syncStateOnline);
      readQueue();
      requestSync();
    };
    const onOffline = (): void => {
      setOnline(false);
      setState({ kind: 'waiting' });
    };
    // A tab that comes back to the screen asks for a pass. `focus` alone is
    // not enough: a browser gives a tab that becomes visible again only the
    // visibility event, so a person who returns to the tab would otherwise
    // wait for the safety interval. One return often sends both events, and a
    // person who moves between two windows returns again soon, so the bound in
    // `lib/focus-pass.ts` holds the ask to one pass for each quiet period.
    const focusPass = createFocusPass();
    const onReturn = (): void => {
      if (focusPass.ask(Date.now())) requestSync();
    };
    let hiddenAt: number | null =
      document.visibilityState === 'hidden' ? Date.now() : null;
    const onVisible = (): void => {
      if (document.visibilityState !== 'visible') {
        hiddenAt ??= Date.now();
        return;
      }
      const now = Date.now();
      const away = hiddenAt === null ? 0 : now - hiddenAt;
      hiddenAt = null;
      if (!resumeStartsCheck(away)) {
        onReturn();
        return;
      }
      // A browser can freeze a hidden tab for days. The return checks the
      // copy before it counts as current, whatever the focus bound says.
      setCheckingSince(now);
      focusPass.ask(now);
      requestSync();
      notices.requestPull(activeWorkspace);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onVisible);
    readQueue();
    const running = engine.run(controller.signal);
    const unregister = syncSession.register({
      stop: () => {
        controller.abort();
        engine.stop();
      },
      finished: running,
    });
    void running.catch(() => {
      setState({ kind: 'stopped' });
    });
    return () => {
      unregisterWake();
      notices.open(null);
      unregister();
      unsubscribe();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onVisible);
      controller.abort();
      engine.stop();
      wake.current = () => {};
      readCurrent.current = () => {};
    };
  }, [store, accountId, workspaceId, syncSession, notices, recheckAccount]);

  // Another tab can hold the lease and read the feed for this one, so the
  // proof comes from the store and not only from the engine of this tab.
  useEffect(() => {
    if (checkingSince === null) {
      setCheckShown(false);
      setCheckTimedOut(false);
      return;
    }
    if (checkEnded(checkingSince, currentAt)) {
      setCheckingSince(null);
      return;
    }
    const since = Date.now() - checkingSince;
    const shown = setTimeout(
      () => setCheckShown(true),
      Math.max(0, checkNoticeDelayMs - since),
    );
    const timedOut = setTimeout(
      () => setCheckTimedOut(true),
      Math.max(0, checkStaleAfterMs - since),
    );
    const poll = setInterval(() => readCurrent.current(), 1000);
    return () => {
      clearTimeout(shown);
      clearTimeout(timedOut);
      clearInterval(poll);
    };
  }, [checkingSince, currentAt]);

  // A new check starts its own deadline.
  useEffect(() => {
    setCheckTimedOut(false);
  }, [checkingSince]);

  const latest = checkShown
    ? freshnessOf({
        checkingSince,
        currentAt,
        online,
        state,
        timedOut: checkTimedOut,
      })
    : currentFreshness;
  const { kind } = latest;
  const syncing = kind === 'stale' && latest.syncing;
  const freshness = useMemo<Freshness>(
    () =>
      kind === 'stale'
        ? { kind, currentAt, syncing }
        : kind === 'checking'
          ? { kind }
          : currentFreshness,
    [kind, currentAt, syncing],
  );

  const requestSync = useCallback((): void => {
    wake.current();
  }, []);
  return useMemo(
    () => ({ state, noteName, requestSync, freshness }),
    [state, noteName, requestSync, freshness],
  );
}
