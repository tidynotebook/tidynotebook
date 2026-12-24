/**
 * How long a start waits for the server before it opens what the device holds.
 *
 * A connection can take a request and never answer it, for example on a train
 * or behind the sign-in page of a hotel. The browser then waits for minutes,
 * while the notes are on the device.
 */
export const startWaitMs = 2_000;

/** The time that a request always gets, also after a slow document. */
const shortestWaitMs = 500;

/**
 * The wait for the first request of a page that opened `now` milliseconds
 * ago. The document and the request share one wait, so a connection that does
 * not answer costs the time one time.
 */
export function pageWaitMs(now: number): number {
  return Math.max(shortestWaitMs, startWaitMs - now);
}

/** Whether `answer` settled in the time. Its failure is an answer too. */
export function settlesWithin(
  answer: Promise<unknown>,
  ms: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    const settled = (): void => {
      clearTimeout(timer);
      resolve(true);
    };
    answer.then(settled, settled);
  });
}
