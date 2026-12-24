import { setTimeout as delay } from 'node:timers/promises';
import { readProperty } from '../values.ts';
import type { ContractCall } from './registry.ts';

/** The pause before each new try. */
const pausesMs = [250, 1000] as const;

/** An AI app stops a tool call that takes too long, so no try starts later. */
const lastStartMs = 12_000;

/**
 * Sends a write again when the storage was not available for it.
 *
 * A write with a mutation identity leaves a receipt when it is saved. A new
 * try with the same body gets the result of that receipt, or saves the work
 * that was not saved, so it never saves the work two times. A write without
 * an identity has no receipt and gets no new try.
 *
 * An app that closed its request can already send the save again under another
 * identity, so it also gets no new try.
 *
 * One tool call uses one instance, so its writes share the time limit.
 */
export function withWriteRetries(
  call: ContractCall,
  clientLeft: () => boolean,
  now: () => number = () => performance.now(),
  pause: (ms: number) => Promise<unknown> = delay,
): ContractCall {
  const startedAt = now();
  return async (id, input) => {
    let answer = await call(id, input);
    if (typeof readProperty(input?.body, 'mutationId') !== 'string')
      return answer;
    for (const pauseMs of pausesMs) {
      if (
        answer.status !== 503 ||
        readProperty(answer.body, 'code') !== 'storage_unavailable' ||
        now() - startedAt + pauseMs > lastStartMs
      )
        return answer;
      await pause(pauseMs);
      if (clientLeft()) return answer;
      answer = await call(id, input);
    }
    return answer;
  };
}
