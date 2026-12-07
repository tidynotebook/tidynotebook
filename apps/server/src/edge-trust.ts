/**
 * Which requests the edge gate did not trust (see `./edge-gate.ts`).
 *
 * A probe of the platform passes the gate without the proof, so the readiness
 * answer reads this set and states no detail of a dependency to such a probe.
 * The set holds the raw request, so no header or property can add or remove
 * an entry.
 */
import type { IncomingMessage } from 'node:http';

const untrusted = new WeakSet<IncomingMessage>();

/** Records that a request passed the gate without its proof. */
export function markUntrusted(request: IncomingMessage): void {
  untrusted.add(request);
}

/** Whether a request passed the gate without its proof. */
export function isUntrusted(request: IncomingMessage): boolean {
  return untrusted.has(request);
}
