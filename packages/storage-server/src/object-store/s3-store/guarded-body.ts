import type { Readable } from 'node:stream';
import { exactLength } from '../exact-length.ts';

/**
 * A body checked against its stated length, and the signal that stops the
 * call that sends it.
 *
 * The HTTP client of the SDK writes a body to the socket and waits for the
 * answer. A body that fails half way leaves that request open until the
 * service gives up, so the failure aborts the call, and the call answers the
 * failure of the body.
 */
export function guardedBody(
  body: Readable,
  size: number,
): {
  readonly checked: Readable;
  readonly signal: AbortSignal;
  readonly failure: () => unknown;
} {
  const controller = new AbortController();
  let failure: unknown = null;
  const checked = exactLength(body, size);
  checked.once('error', (error) => {
    failure = error;
    controller.abort();
  });
  return { checked, signal: controller.signal, failure: () => failure };
}
