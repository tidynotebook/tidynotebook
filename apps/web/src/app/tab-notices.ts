import { useEffect, useState } from 'react';
import { timerSchedule, type LocalStore } from '@tidynotebook/sync';
import { webLogger } from '../logging.ts';
import type { SyncSession } from '../pwa/sync-session.ts';
import { openTabCheck } from '../pwa/sync-tab.ts';
import {
  startTabNotices,
  type TabChannel,
  type TabNoticeDependencies,
  type TabNotices,
} from '../pwa/notices.ts';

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
 */
export function useTabNotices(
  store: LocalStore | null,
  accountId: string | null,
  syncSession: SyncSession,
  currentTabId: () => Promise<string>,
): TabNotices | null {
  const [notices, setNotices] = useState<TabNotices | null>(null);
  useEffect(() => {
    if (store === null || accountId === null) {
      setNotices(null);
      return;
    }
    const dependencies: TabNoticeDependencies = {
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
      schedule: timerSchedule,
      clock: Date.now,
      random: Math.random,
    };
    let tab: TabNotices | null = null;
    let stopped = Promise.resolve();
    let generation = 0;
    let active = true;
    const open = (): void => {
      tab = startTabNotices(dependencies);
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
    const shutdown = (): void => {
      active = false;
      void stop().then(finish);
    };
    const unregister = syncSession.register({
      stop: shutdown,
      finished,
    });
    // A closed tab gives the lease back at once, so another tab takes over
    // without waiting for the lease to expire.
    const onHide = (): void => {
      void stop();
    };
    const onShow = (event: PageTransitionEvent): void => {
      if (!event.persisted || !active || tab !== null) return;
      const showing = ++generation;
      void Promise.all([currentTabId(), stopped])
        .then(([id]) => {
          if (showing === generation && id === syncSession.ownerId) open();
        })
        .catch(dependencies.streamLoadFailed);
    };
    window.addEventListener('pagehide', onHide);
    window.addEventListener('pageshow', onShow);
    if (active) open();
    return () => {
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('pageshow', onShow);
      unregister();
      shutdown();
      setNotices(null);
    };
  }, [store, accountId, syncSession, currentTabId]);
  return notices;
}
