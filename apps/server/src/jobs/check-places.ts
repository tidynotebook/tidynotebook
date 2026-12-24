/** Limits how many checks run at the same time. The others wait in order. */
import { OperationalError } from '@tidynotebook/core';

export type CheckPlaces = <T>(check: () => Promise<T>) => Promise<T>;

/**
 * Runs at most `most` checks at the same time. A check that waits longer than
 * `waitMs` for its place is refused, so the caller can try again later.
 */
export function createCheckPlaces(most: number, waitMs: number): CheckPlaces {
  const waiting = new Set<() => void>();
  let running = 0;

  const place = async (): Promise<void> => {
    if (running < most) {
      running += 1;
      return;
    }
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    waiting.add(resolve);
    const timer = setTimeout(() => {
      waiting.delete(resolve);
      reject(
        new OperationalError(
          'capacity',
          'Tidy Notebook: too many image checks wait.',
        ),
      );
    }, waitMs);
    try {
      await promise;
    } finally {
      clearTimeout(timer);
    }
  };

  return async (check) => {
    await place();
    try {
      return await check();
    } finally {
      // The next check takes the place itself, so `running` stays the same.
      const [next] = waiting;
      if (next === undefined) running -= 1;
      else {
        waiting.delete(next);
        next();
      }
    }
  };
}
