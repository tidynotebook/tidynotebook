/**
 * Whether a request asks not to be tracked. Do Not Track and Global Privacy
 * Control both count, so a browser setting stops every event of the request.
 */
import type { IncomingHttpHeaders } from 'node:http';

export function asksNotToTrack(
  headers: IncomingHttpHeaders | Headers,
): boolean {
  if (headers instanceof Headers)
    return headers.get('dnt') === '1' || headers.get('sec-gpc') === '1';
  return headers['dnt'] === '1' || headers['sec-gpc'] === '1';
}
