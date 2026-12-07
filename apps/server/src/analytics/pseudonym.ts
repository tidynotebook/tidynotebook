/**
 * The pseudonym of an account in analytics events.
 *
 * It is a keyed digest of the account id, so the analytics service never
 * holds an id that our database knows, and nobody without the key can find
 * the account of a pseudonym. The hosted billing service uses the same key,
 * so its events join the events of the core server.
 */
import { createHmac } from 'node:crypto';

export function pseudonymOf(idKey: string, accountId: string): string {
  return createHmac('sha256', idKey)
    .update(`account:${accountId}`)
    .digest('base64url');
}

/**
 * A stable UUID for a fact that more than one replica can report, such as
 * the first activity of an account on one day. The service keeps one event
 * for one UUID.
 */
export function stableEventId(idKey: string, fact: string): string {
  const hex = createHmac('sha256', idKey).update(`event:${fact}`).digest('hex');
  // Version 8 (custom) and the RFC 9562 variant bits.
  const variant = (
    (Number.parseInt(hex.slice(16, 17), 16) & 0x3) |
    0x8
  ).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
