/**
 * The two notices of the installed application.
 *
 * An installed worker waits until the person accepts the update, so the
 * shell has to offer it. Durable local storage has to be asked for. A
 * refusal is said once for the device, quietly, and strongly only while work
 * that is on this device alone is at risk (`pwa/persistence.ts`).
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { Button, Notice, Toast } from '@tidynotebook/ui';
import { describeStorageFailure } from '../pwa/lifecycle.ts';
import {
  pageInput,
  usableDuringUpdate,
  watchTypedFields,
  type PageInput,
} from '../pwa/input-hold.ts';
import {
  closedTimeoutMs,
  closeForUpdate,
  currentUpdateRegistration,
  holdTabLock,
  listenForUpdates,
  postUpdateMessage,
  runUpdate,
  UpdateFailedError,
  updateFailureMessage,
  type TabLock,
} from '../pwa/update.ts';
import { startBrowserUpdateCheck } from '../pwa/update-check.ts';
import { productNameUnbroken } from '@tidynotebook/core';

/**
 * Watches the worker registration for a version that waits to activate, and
 * asks the server for a new version while the tab stays open.
 */
function useWaitingUpdate(): boolean {
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    const container = navigator.serviceWorker;
    if (container === undefined) return;
    let cancelled = false;
    let registration: ServiceWorkerRegistration | null = null;
    let removeInstalling = (): void => {};
    let stopUpdateCheck = (): void => {};
    const check = (): void => {
      if (cancelled) return;
      // The first worker of a device waits for a moment too. It is no update.
      setWaiting(registration?.waiting != null && registration.active !== null);
    };
    const watchInstalling = (): void => {
      removeInstalling();
      const installing = registration?.installing;
      if (installing === undefined || installing === null) {
        removeInstalling = (): void => {};
        check();
        return;
      }
      installing.addEventListener('statechange', check);
      removeInstalling = () =>
        installing.removeEventListener('statechange', check);
      check();
    };
    void container
      .getRegistration()
      .then((found) => {
        if (cancelled) return;
        registration = found ?? null;
        watchInstalling();
        registration?.addEventListener('updatefound', watchInstalling);
        if (registration !== null)
          stopUpdateCheck = startBrowserUpdateCheck(registration);
      })
      .catch(() => undefined);
    container.addEventListener('controllerchange', check);
    return () => {
      cancelled = true;
      removeInstalling();
      stopUpdateCheck();
      registration?.removeEventListener('updatefound', watchInstalling);
      container.removeEventListener('controllerchange', check);
    };
  }, []);

  return waiting;
}

/** What this tab says when it cannot store its text for an update. */
const keptOpenMessage =
  'This tab could not store its text, so it stays open. Copy your text, then close the tab.';

const reload = (): void => {
  window.location.reload();
};

/** The page input for one update, which also states that the page is held. */
function inputWith(setHeld: (held: boolean) => void): PageInput {
  const input = pageInput();
  return {
    openWords: input.openWords,
    hold: () => {
      setHeld(true);
      return input.hold();
    },
    release: () => {
      setHeld(false);
      input.release();
    },
  };
}

const reloadButton = (
  <span {...usableDuringUpdate}>
    <Button variant="secondary" size="compact" onClick={reload}>
      Reload
    </Button>
  </span>
);

/**
 * Offers the waiting version, and closes this tab for an update of another.
 *
 * The notice shows when a new worker waits, and when the server needs a newer
 * application before this tab syncs again. Accepting runs `runUpdate`: it
 * stores the text of every open tab, closes each of them, and only then lets
 * the new worker take over. A step that fails keeps the text and says what to
 * do next.
 *
 * Every tab also listens for the update of another tab. It stores its text,
 * stops, closes its database, and then reloads when that update ends.
 *
 * A page that takes no input for an update says so in a toast, because the
 * notice stands in the page that is held.
 */
export function UpdateNotice({
  store,
  ownerId,
  required,
  onFlushDrafts,
  onStopQueue,
}: {
  readonly store: LocalStore | null;
  readonly ownerId: string;
  /** The server needs a newer application before this tab syncs again. */
  readonly required: boolean;
  readonly onFlushDrafts: () => Promise<void>;
  readonly onStopQueue: () => Promise<void>;
}): ReactNode {
  const waiting = useWaitingUpdate();
  const [problem, setProblem] = useState<string | null>(null);
  const [mustReload, setMustReload] = useState(false);
  const [busy, setBusy] = useState(false);
  const [held, setHeld] = useState(false);
  const [closing, setClosing] = useState(false);
  const [closed, setClosed] = useState(false);
  const tabLock = useRef<TabLock | null>(null);
  const closedRef = useRef(false);
  const settledRef = useRef(false);
  // The listener below lives as long as the tab, so it reads the current
  // callbacks through a ref instead of subscribing again on every render.
  const effects = useRef({ store, onFlushDrafts, onStopQueue });
  effects.current = { store, onFlushDrafts, onStopQueue };

  useEffect(() => {
    const lock = holdTabLock(store, ownerId);
    tabLock.current = lock;
    return () => {
      lock.leave();
      tabLock.current = null;
    };
  }, [store, ownerId]);

  useEffect(watchTypedFields, []);

  useEffect(
    () =>
      listenForUpdates(ownerId, (message) => {
        if (message.type === 'NOTESAPP_UPDATE_SETTLED') {
          settledRef.current = true;
          if (closedRef.current) reload();
          return;
        }
        if (closedRef.current) return;
        settledRef.current = false;
        const current = effects.current;
        void closeForUpdate({
          input: inputWith(setClosing),
          flushDrafts: current.onFlushDrafts,
          stopQueue: current.onStopQueue,
          closeStore: () => current.store?.close() ?? Promise.resolve(),
          leave: () => tabLock.current?.leave(),
        }).then((outcome) => {
          if (outcome !== 'closed') {
            setProblem(
              outcome === 'kept'
                ? keptOpenMessage
                : updateFailureMessage(outcome),
            );
            return;
          }
          closedRef.current = true;
          setClosed(true);
          if (settledRef.current) reload();
          else setTimeout(reload, closedTimeoutMs);
        });
      }),
    [ownerId],
  );

  const install = useCallback((): void => {
    setBusy(true);
    setProblem(null);
    void (async (): Promise<void> => {
      try {
        await runUpdate({
          registration: await currentUpdateRegistration(),
          input: inputWith(setHeld),
          flushDrafts: onFlushDrafts,
          stopQueue: onStopQueue,
          closeStore: () => store?.close() ?? Promise.resolve(),
          tabs: tabLock.current ?? holdTabLock(store, ownerId),
          post: (message) => {
            postUpdateMessage(ownerId, message);
          },
          reload,
        });
      } catch (failure: unknown) {
        setBusy(false);
        if (failure instanceof UpdateFailedError) {
          setMustReload(failure.reason === 'start-failed');
          setProblem(failure.message);
          return;
        }
        // A draft that could not be stored stops the update before any tab
        // closes, so the sentence is the one of that storage failure.
        setProblem(describeStorageFailure(failure));
      }
    })();
  }, [store, ownerId, onFlushDrafts, onStopQueue]);

  const toast = closing ? (
    <Toast
      message={`${productNameUnbroken} updates in another tab. This tab reloads when the update is done.`}
    >
      {closed && reloadButton}
    </Toast>
  ) : held && mustReload && problem !== null ? (
    <Toast message={problem}>{reloadButton}</Toast>
  ) : held ? (
    <Toast
      message={`${productNameUnbroken} updates now. You can type again in a moment.`}
    />
  ) : null;
  const shown = mustReload ? null : problem;
  if (!waiting && !required)
    return (
      <>
        {shown !== null && <Notice tone="problem" message={shown} />}
        {toast}
      </>
    );
  return (
    <>
      <Notice
        tone={shown === null ? 'info' : 'problem'}
        message={
          shown ??
          (required
            ? `A new version of ${productNameUnbroken} is needed to save to the server.`
            : `A new version of ${productNameUnbroken} is ready.`)
        }
      >
        <Button
          variant="primary"
          size="compact"
          disabled={busy}
          onClick={install}
        >
          {busy ? 'Updating' : 'Update now'}
        </Button>
      </Notice>
      {toast}
    </>
  );
}
