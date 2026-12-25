import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { LocalStore, SyncNotice } from '@tidynotebook/sync';
import { addAppAccess } from '../lib/app-access-kept.ts';
import { createCoalescedRead } from '../lib/coalesced-read.ts';
import { createCopyReturn } from '../lib/copy-return.ts';
import { onPageReturn } from '../lib/page-return.ts';
import { watchPageAway } from '../lib/page-away.ts';
import { displayNoteName } from '../lib/note-name.ts';
import {
  noticeNeedsConsent,
  noticeReadsQueue,
  noticeRechecksAccount,
  notLoadedSyncState,
  startingSyncState,
  syncQueueOf,
  syncStateOfNotice,
  syncStateOfQueue,
  syncStateOnline,
  type SyncQueue,
  type SyncState,
} from '../lib/sync-state.ts';
import { useCopyCheck } from './copy-check.ts';
import { useInputHold } from './input-hold.ts';
import { SessionContext } from './session-context.ts';
import {
  type SyncValue,
  NoticesContext,
  SyncLoadFailedContext,
} from './sync-context.ts';
import { useSyncSession } from './sync.ts';
import { useWaitingWords } from './waiting-words.ts';

const isOnline = (): boolean =>
  typeof navigator === 'undefined' || navigator.onLine;

/** Follows the connection of the browser, also before the engine loads. */
function useConnection(): boolean {
  const [online, setOnline] = useState(isOnline);
  useEffect(() => {
    const follow = (): void => setOnline(isOnline());
    follow();
    window.addEventListener('online', follow);
    window.addEventListener('offline', follow);
    return () => {
      window.removeEventListener('online', follow);
      window.removeEventListener('offline', follow);
    };
  }, []);
  return online;
}

/**
 * What the engine of one workspace reported.
 *
 * Another workspace starts with no report in the same commit, because a request
 * that failed for the one before says nothing about its copy.
 */
function useSyncReport(workspaceId: string | null) {
  const [reported, setReported] = useState(workspaceId);
  const [state, setState] = useState<SyncState>(startingSyncState);
  const [noteName, setNoteName] = useState<string | null>(null);
  if (reported !== workspaceId) {
    setReported(workspaceId);
    setState(startingSyncState);
    setNoteName(null);
  }
  return { state, setState, noteName, setNoteName };
}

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
  const report = useSyncReport(workspaceId);
  const { setState, noteName, setNoteName } = report;
  const online = useConnection();
  const notices = useContext(NoticesContext);
  const loadFailed = useContext(SyncLoadFailedContext) && online;
  const state =
    notices === null && loadFailed ? notLoadedSyncState : report.state;
  const { check, freshness } = useCopyCheck(online, state);
  const hold = useInputHold(store, accountId, workspaceId, online, state);
  const savingWords = useWaitingWords(store, accountId, workspaceId);
  const syncSession = useSyncSession();
  const { recheck: recheckAccount, confirmed } = useContext(SessionContext);
  const accountConfirmed = useRef(false);
  accountConfirmed.current = confirmed;
  const wake = useRef<() => void>(() => {});

  useEffect(() => {
    const isOpen = store !== null && accountId !== null && workspaceId !== null;
    // The copy is on the screen before the engine loads, so its check starts
    // here, together with the hold of its input.
    if (isOpen) check.open({ store, accountId, workspaceId }, hold.read);
    else check.clear();
    if (!isOpen || notices === null) {
      setState(startingSyncState);
      setNoteName(null);
      return;
    }
    const activeStore = store;
    const activeAccount = accountId;
    const activeWorkspace = workspaceId;
    const controller = new AbortController();
    // The tab that holds the lease reads the feed for this one, and it can
    // rest for minutes on a healthy stream, so the check asks it for a pass.
    notices.requestPull(activeWorkspace);
    // The last queue this hook read. A notice states its state through it at
    // once, so a send of one note never reads as "everything is saved" for
    // a moment while a parked save still waits.
    let queue: SyncQueue | null = null;
    let connectedBefore = false;
    const onNotice = (notice: SyncNotice): void => {
      if (notice.kind === 'app-access')
        addAppAccess(activeAccount, activeWorkspace, notice.news);
      // A paused session cannot send for this account. The lease goes to a
      // tab that can, so a tab of another account is not kept waiting. Consent
      // belongs to the account, so no other tab can send either.
      if (notice.kind === 'paused' && !noticeNeedsConsent(notice))
        void notices.suspend();
      // A recovered connection clears the account banner of an offline
      // start. A locked refusal also reads the account. The first proof of an
      // engine is no recovery when the server already confirmed the account.
      if (
        noticeRechecksAccount(notice, {
          confirmed: accountConfirmed.current,
          connectedBefore,
        })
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
      if (noticeReadsQueue(notice)) queueRead.ask();
      if (notice.kind === 'current') check.read();
    };
    const engine = notices.createEngine(store, accountId, workspaceId, {
      announce: savingWords(onNotice, controller.signal),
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
     *
     * A move of a folder announces one change for each of its notes. A read
     * for each of them took seconds and gigabytes in a large folder.
     */
    const queueRead = createCoalescedRead(async () => {
      if (!isOnline()) {
        setState({ kind: 'waiting' });
        return;
      }
      // A queue that cannot be read changes nothing the person needs to act
      // on; the engine reports a real failure on its own.
      const [entries, tasks] = await Promise.all([
        activeStore.pending(activeAccount, activeWorkspace),
        activeStore.tasks.list(activeAccount, activeWorkspace),
      ]);
      if (controller.signal.aborted) return;
      const read = syncQueueOf(
        entries,
        tasks.filter((task) => !task.accepted),
      );
      queue = read;
      setState((current) => syncStateOfQueue(current, read));
    });
    const unsubscribe = store.subscribe((change) => {
      if (
        change.accountId === accountId &&
        change.workspaceId === workspaceId &&
        (change.kind === 'queue' || change.kind === 'reset')
      ) {
        if (change.accessReset === 'viewer') setState(syncStateOnline);
        queueRead.ask();
        if (change.sending !== true) requestSync();
      }
    });
    const onOnline = (): void => {
      setState(syncStateOnline);
      queueRead.ask();
      requestSync();
    };
    const onOffline = (): void => {
      setState({ kind: 'waiting' });
    };
    const back = createCopyReturn({
      check,
      hold,
      requestSync,
      requestPull: () => {
        notices.requestPull(activeWorkspace);
      },
      now: Date.now,
    });
    const onVisibility = (): void => {
      back.visibility(document.visibilityState === 'visible');
    };
    const away = watchPageAway(back.afterLong);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', back.focused);
    document.addEventListener('visibilitychange', onVisibility);
    queueRead.ask();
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
      queueRead.stop();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', back.focused);
      document.removeEventListener('visibilitychange', onVisibility);
      controller.abort();
      engine.stop();
      wake.current = () => {};
      check.close(away.end());
    };
  }, [
    store,
    accountId,
    workspaceId,
    syncSession,
    notices,
    recheckAccount,
    check,
    hold,
    savingWords,
    setState,
    setNoteName,
  ]);

  const requestSync = useCallback((): void => {
    wake.current();
  }, []);
  return useMemo(
    () => ({ state, noteName, requestSync, freshness, inputHold: hold }),
    [state, noteName, requestSync, freshness, hold],
  );
}
