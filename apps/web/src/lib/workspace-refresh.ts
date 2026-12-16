/**
 * When the application asks for the workspace list again.
 *
 * The list shows a change of another device and a membership that ended, so a
 * page on the screen asks at a fixed interval. Nobody reads a hidden page, so
 * a hidden page asks for nothing. A return to a page whose list is older than
 * the interval asks at once.
 */

/** The longest age of the list on a visible page, in milliseconds. */
export const workspaceRefreshMs = 30_000;

/** What the refresh needs from the page. */
export type WorkspaceRefreshPorts = {
  readonly ask: () => void;
  readonly visible: () => boolean;
  readonly online: () => boolean;
  readonly now: () => number;
  /** Hears each return to the page. */
  readonly onReturn: (listener: () => void) => () => void;
  readonly onOnline: (listener: () => void) => () => void;
  /** Calls the listener one time. Answers how to stop it. */
  readonly after: (ms: number, listener: () => void) => () => void;
};

/** Starts the refresh and answers how to stop it. */
export function startWorkspaceRefresh(
  ports: WorkspaceRefreshPorts,
): () => void {
  let dueAt = 0;
  let cancel = (): void => {};
  const wait = (): void => {
    cancel();
    dueAt = ports.now() + workspaceRefreshMs;
    cancel = ports.after(workspaceRefreshMs, askNow);
  };
  const askWhenDue = (): void => {
    if (ports.now() < dueAt || !ports.visible() || !ports.online()) return;
    wait();
    ports.ask();
  };
  // A hidden page stays due, so its return asks.
  function askNow(): void {
    dueAt = 0;
    askWhenDue();
  }
  wait();
  const removers = [ports.onOnline(askNow), ports.onReturn(askWhenDue)];
  return () => {
    cancel();
    for (const remove of removers) remove();
  };
}

/** Starts the refresh on the page of this browser. */
export function startBrowserWorkspaceRefresh(ask: () => void): () => void {
  const hear = (
    target: Document | Window,
    type: string,
    listener: () => void,
  ): (() => void) => {
    target.addEventListener(type, listener);
    return () => target.removeEventListener(type, listener);
  };
  return startWorkspaceRefresh({
    ask,
    visible: () => document.visibilityState === 'visible',
    online: () => navigator.onLine,
    now: Date.now,
    onReturn: (listener) => hear(document, 'visibilitychange', listener),
    onOnline: (listener) => hear(window, 'online', listener),
    after: (ms, listener) => {
      const timer = window.setTimeout(listener, ms);
      return () => window.clearTimeout(timer);
    },
  });
}
