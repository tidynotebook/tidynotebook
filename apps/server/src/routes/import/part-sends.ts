import { importPartRanges } from '@tidynotebook/core';
import type { AttemptCounter } from '../../plugins/attempt-store.ts';
import { AttemptsExceededError } from '../../plugins/problem.ts';

const hourMs = 3_600_000;

/** The parts that one account can send in one hour, in all its imports. */
export const accountPartSends = 1000;

/** How often the page sends one part before it asks the person. */
const sendsOfOnePart = 4;

/** More sends for each import, for a person who tries again many times. */
const spareSends = 36;

/** The parts that one import of `size` bytes can send in one hour. */
export function importPartSends(size: number): number {
  return importPartRanges(size).length * sendsOfOnePart + spareSends;
}

/**
 * Counts one send of a part, or refuses it and states when the sender can go
 * on. The upload and its earlier parts stay.
 */
export async function countPartSend(
  attempts: Pick<AttemptCounter, 'count'>,
  setHeader: (name: string, value: string) => void,
  key: string,
  max: number,
): Promise<void> {
  const { current, ttl } = await attempts.count(
    `import-parts:${key}`,
    hourMs,
    Date.now(),
  );
  if (current <= max) return;
  setHeader('retry-after', String(Math.max(1, Math.ceil(ttl / 1000))));
  throw new AttemptsExceededError();
}
