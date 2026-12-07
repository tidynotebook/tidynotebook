/**
 * Whether a request asks not to be tracked. Do Not Track and Global Privacy
 * Control both count, so a browser setting stops every event of the request.
 */
import type { IncomingHttpHeaders } from 'node:http';

export function asksNotToTrack(headers: IncomingHttpHeaders): boolean {
  return headers['dnt'] === '1' || headers['sec-gpc'] === '1';
}
