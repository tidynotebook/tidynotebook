import { useEffect, useState } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { loadUntilReady } from '../lib/load-until-ready.ts';
import { webLogger } from '../logging.ts';
import type { SyncSession } from '../pwa/sync-session.ts';
import { openTabCheck } from '../pwa/sync-tab.ts';
import type {
  TabChannel,
  TabNoticeDependencies,
  TabNotices,
} from '../pwa/notices.ts';

/**
 * How many loads of the sync code can fail before the page says so. The fourth
 * comes about seven seconds after the first.
 */
const failuresBeforeNotice = 4;

/** One channel between the tabs of this browser profile. */
function browserChannel(name: string): TabChannel {
  // A browser without the channel serves only its own tab, as before.
  if (typeof BroadcastChannel === 'undefined')
    return { post: () => {}, onMessage: () => {}, close: () => {} };
  const channel = new BroadcastChannel(name);
  return {
    post: (message) => {
      channel.postMessage(message);
    },
    onMessage: (listener) => {
      channel.onmessage = (event: MessageEvent<unknown>): void => {
        listener(event.data);
      };
    },
    close: () => {
      channel.close();
    },
  };
}

/**
 * Runs the notices of this tab for one account.
 *
 * The notices hold the sender lease of the tab, so the engines of the tab
 * start only once they exist, and the lease is given back when the account
 * changes, the tab closes, or an update stops the sync session.
 *
 * The engine and the notices load after the first render. Until they arrive,
 * each save waits in the store of this device, as it does with no connection.
 * `loadFailed` states that they do not arrive although the device is online. A
 * release can remove the file that this page asks for, and then only a reload
 * helps.
 */
export function useTabNotices(
  store: LocalStore | null,
  accountId: string | null,
  syncSession: SyncSession,
  currentTabId: () => Promise<string>,
): { readonly notices: TabNotices | null; readonly loadFailed: boolean } {
  const [notices, setNotices] = useState<TabNotices | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  useEffect(() => {
    if (store === null || accountId === null) {
      setNotices(null);
      return;
    }
    const dependencies: Omit<TabNoticeDependencies, 'schedule'> = {
      store,
      accountId,
      tabId: syncSession.ownerId,
      isOpen: openTabCheck(navigator.locks),
      channel: browserChannel,
      loadStream: () =>
        import('../pwa/notice-stream.ts').then(
          (module) => module.createTabNoticeStream,
        ),
      streamLoadFailed: () => webLogger.emit('web.notices_unavailable', {}),
      clock: Date.now,
      random: Math.random,
    };
    let tab: TabNotices | null = null;
    let stopped = Promise.resolve();
    let generation = 0;
    let active = true;
    let hidden = false;
    let runtime: typeof import('../pwa/sync-runtime.ts') | null = null;
    const open = (): void => {
      if (runtime === null || tab !== null) return;
      tab = runtime.startTabNotices({
        ...dependencies,
        schedule: runtime.timerSchedule,
      });
      setNotices(tab);
    };
    const stop = (): Promise<void> => {
      generation += 1;
      if (tab !== null) {
        stopped = tab.stop().catch(() => {});
        tab = null;
      }
      return stopped;
    };
    let finish: () => void = () => {};
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let cancelLoad: () => void = () => {};
    const shutdown = (): void => {
      active = false;
      cancelLoad();
      void stop().then(finish);
    };
    const unregister = syncSession.register({
      stop: shutdown,
      finished,
    });
    // A closed tab gives the lease back at once, so another tab takes over
    // without waiting for the lease to expire.
    const onHide = (): void => {
      hidden = true;
      void stop();
    };
    const onShow = (event: PageTransitionEvent): void => {
      if (!event.persisted || !active || tab !== null) return;
      const showing = ++generation;
      void Promise.all([currentTabId(), stopped])
        .then(([id]) => {
          if (showing !== generation || id !== syncSession.ownerId) return;
          hidden = false;
          open();
        })
        .catch(dependencies.streamLoadFailed);
    };
    window.addEventListener('pagehide', onHide);
    window.addEventListener('pageshow', onShow);
    if (active)
      cancelLoad = loadUntilReady(
        () => import('../pwa/sync-runtime.ts'),
        (loaded) => {
          runtime = loaded;
          setLoadFailed(false);
          if (!hidden) open();
        },
        (failures) => {
          if (failures === 1) dependencies.streamLoadFailed();
          if (failures >= failuresBeforeNotice) setLoadFailed(true);
        },
      );
    return () => {
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('pageshow', onShow);
      unregister();
      shutdown();
      setNotices(null);
      setLoadFailed(false);
    };
  }, [store, accountId, syncSession, currentTabId]);
  return { notices, loadFailed };
}
