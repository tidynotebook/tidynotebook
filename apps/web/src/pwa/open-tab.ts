/**
 * What each open tab does for an update from its first moment.
 *
 * The tab holds its lock, so no other tab starts a new version while this one
 * can have text that is not stored. It also keeps the messages of an update
 * that arrive before the code that answers them (`update.ts`) is loaded.
 */

/** The channel that carries the messages of an update between tabs. */
export const updateChannelName = 'notesapp-update';

/** The Web Lock that every open tab holds in shared mode. */
export const openTabLockName = 'notesapp-open-tab';

/** This tab, as an update needs it. */
export type OpenTab = {
  /** The Web Locks API, or `null` where the browser has none. */
  readonly locks: LockManager | null;
  /** Holds the shared lock. The lock ends by itself when the tab unloads. */
  readonly hold: () => void;
  /** Gives up the shared lock. */
  readonly leave: () => void;
  /** Hears each message, also the ones that came before this call. */
  readonly listen: (listener: (data: unknown) => void) => () => void;
  /** Gives up the lock and the channel. */
  readonly close: () => void;
};

/** Opens this tab for the updates of this browser. */
export function openTab(
  locks: LockManager | null = navigator.locks ?? null,
): OpenTab {
  let release: (() => void) | null = null;
  const hold = (): void => {
    if (release !== null) return;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    void locks
      ?.request(openTabLockName, { mode: 'shared' }, () => held)
      .catch(() => undefined);
  };
  const leave = (): void => {
    release?.();
    release = null;
  };
  const channel =
    typeof BroadcastChannel === 'undefined'
      ? null
      : new BroadcastChannel(updateChannelName);
  const waiting: unknown[] = [];
  const wait = (data: unknown): void => {
    waiting.push(data);
  };
  let hear = wait;
  if (channel !== null)
    channel.onmessage = (event: MessageEvent<unknown>) => hear(event.data);
  hold();
  return {
    locks,
    hold,
    leave,
    listen: (listener) => {
      hear = listener;
      for (const data of waiting.splice(0)) listener(data);
      return () => {
        hear = wait;
      };
    },
    close: () => {
      leave();
      channel?.close();
    },
  };
}
