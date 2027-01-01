import { importPartRanges } from '@tidynotebook/core';
import type { AttemptCounter } from '../../plugins/attempt-store.ts';
import { AttemptsExceededError } from '../../plugins/problem.ts';

const hourMs = 3_600_000;

/** The parts that one account can send in one hour, in all its imports. */
export const accountPartSends = 1000;

/**
 * The completions that one account can send in one hour, and also its aborts.
 * The page tries one completion 4 times and one abort 2 times by itself.
 */
export const accountEndSends = 500;

/** How often the page sends one part before it asks the person. */
const sendsOfOnePart = 4;

/** More sends for each import, for a person who tries again many times. */
const spareSends = 36;

/** The parts that one import of `size` bytes can send in one hour. */
export function importPartSends(size: number): number {
  return importPartRanges(size).length * sendsOfOnePart + spareSends;
}

/**
 * Counts one send of a step of an import, or refuses it and states when the
 * sender can go on. The upload and its earlier parts stay.
 *
 * @param key the step, with the account and the import that it counts for.
 */
export async function countImportSend(
  attempts: Pick<AttemptCounter, 'count'>,
  reply: { header(name: string, value: string): unknown },
  key: string,
  max: number,
): Promise<void> {
  const { current, ttl } = await attempts.count(
    `import-${key}`,
    hourMs,
    Date.now(),
  );
  if (current <= max) return;
  reply.header('retry-after', String(Math.max(1, Math.ceil(ttl / 1000))));
  throw new AttemptsExceededError();
}
