/** The wait before the second try, which doubles after each failure. */
const firstWaitMs = 1_000;

/** The longest wait between two tries. */
const longestWaitMs = 15_000;

/**
 * Loads a module that the page needs but does not draw with, until it arrives.
 *
 * A failed load tries again after a wait, and at once when the connection
 * returns. `failed` hears the count of the failures so far. The answer stops the
 * tries.
 */
export function loadUntilReady<T>(
  load: () => Promise<T>,
  ready: (value: T) => void,
  failed: (failures: number) => void = () => {},
): () => void {
  let stopped = false;
  let loading = false;
  let waitMs = firstWaitMs;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = (): void => {
    stopped = true;
    clearTimeout(timer);
    window.removeEventListener('online', ask);
  };
  function ask(): void {
    if (stopped || loading) return;
    clearTimeout(timer);
    loading = true;
    load().then(
      (value) => {
        if (stopped) return;
        stop();
        ready(value);
      },
      () => {
        loading = false;
        if (stopped) return;
        failures += 1;
        failed(failures);
        timer = setTimeout(ask, waitMs);
        waitMs = Math.min(longestWaitMs, waitMs * 2);
      },
    );
  }
  window.addEventListener('online', ask);
  ask();
  return stop;
}
