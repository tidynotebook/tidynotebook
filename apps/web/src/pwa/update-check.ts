/**
 * Asks the server for a new worker while the application stays open.
 *
 * A browser looks for a new worker only when a document loads. A tab that
 * stays open, and an installed application that a phone resumes from memory,
 * load no document, so they kept an old version for hours after a release
 * and the update notice never showed. This check asks again when the
 * application becomes visible, when the device is online again, and on a
 * timer while it is visible. The new worker still waits until the person
 * accepts it (record 0086).
 */

/** The shortest time between two checks. */
export const updateCheckThrottleMs = 5 * 60_000;

/** How often a visible application checks. */
export const updateCheckIntervalMs = 60 * 60_000;

/** Every effect of the check, so a test drives each one. */
export type UpdateCheckPorts = {
  /** Asks the server for a new worker. The check ignores a rejection. */
  readonly update: () => Promise<void>;
  readonly visible: () => boolean;
  /** Milliseconds since an arbitrary start. */
  readonly now: () => number;
  /** Calls the listener when the visibility changes. Returns the removal. */
  readonly onVisibilityChange: (listener: () => void) => () => void;
  /** Calls the listener when the device is online again. */
  readonly onOnline: (listener: () => void) => () => void;
  /** Calls the listener at each interval. Returns the removal. */
  readonly every: (ms: number, listener: () => void) => () => void;
};

/**
 * Starts the check and returns its stop.
 *
 * The page load already asked for a worker, so the first check waits for an
 * event or for the timer.
 */
export function startUpdateCheck(ports: UpdateCheckPorts): () => void {
  let last = ports.now();
  const check = (): void => {
    if (!ports.visible()) return;
    const now = ports.now();
    if (now - last < updateCheckThrottleMs) return;
    last = now;
    void ports.update().catch(() => undefined);
  };
  const removers = [
    ports.onVisibilityChange(check),
    ports.onOnline(check),
    ports.every(updateCheckIntervalMs, check),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}

/** Starts the check on the worker registration of this browser. */
export function startBrowserUpdateCheck(
  registration: ServiceWorkerRegistration,
): () => void {
  return startUpdateCheck({
    update: () => registration.update().then(() => undefined),
    visible: () => document.visibilityState === 'visible',
    now: () => performance.now(),
    onVisibilityChange: (listener) => {
      document.addEventListener('visibilitychange', listener);
      return () => {
        document.removeEventListener('visibilitychange', listener);
      };
    },
    onOnline: (listener) => {
      window.addEventListener('online', listener);
      return () => {
        window.removeEventListener('online', listener);
      };
    },
    every: (ms, listener) => {
      const timer = setInterval(listener, ms);
      return () => {
        clearInterval(timer);
      };
    },
  });
}
