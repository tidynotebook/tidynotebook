import type { FastifyRequest } from 'fastify';

/** Header names that never travel to the protocol handler. */
const droppedRequestHeaders = new Set([
  'content-length',
  'connection',
  'forwarded',
]);

/** Whether one header name states a hop in front of this server. */
function isForwardedHeader(name: string): boolean {
  return droppedRequestHeaders.has(name) || name.startsWith('x-forwarded-');
}

/**
 * The headers of a Fastify request as a Web standard `Headers` object.
 *
 * The identity adapter passes them to `auth.api.getSession`, which reads the
 * session cookie from them.
 *
 * Every header that states a hop is removed first, and one `x-forwarded-for`
 * that holds `request.ip` replaces them. The protocol library reads the client
 * address from that header, and the address of this server is the one answer:
 * it is the peer address of the socket, or the address that a configured proxy
 * forwarded. Without this step the library would believe the header of any
 * caller, and the attempt limit of the identity routes would count a new
 * client for each forged address. See
 * [decision 0043](https://github.com/tidynotebook/tidynotebook/blob/f6a81621c7116d9cdf87f1a5bb3bfd2811a90afe/docs/decisions/0043-one-decider-of-the-client-address.md).
 */
export function toRequestHeaders(request: FastifyRequest): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (isForwardedHeader(name)) continue;
    if (typeof value === 'string') headers.append(name, value);
    else if (Array.isArray(value))
      for (const entry of value) headers.append(name, entry);
  }
  // A socket that closed before the hook runs carries no address. The library
  // then reads no address at all, which is the safe answer.
  const client = request.ip;
  if (client) headers.set('x-forwarded-for', client);
  return headers;
}

/**
 * Converts a Fastify request into the Web standard request that Better Auth
 * reads.
 *
 * The body arrives as raw bytes, because `register.ts` gives the auth routes
 * their own content type parser. Re-serializing a parsed body would change it,
 * and Better Auth signs and checks some of these bodies.
 */
export function toWebRequest(origin: string, request: FastifyRequest): Request {
  const url = new URL(request.url, origin);
  const headers = toRequestHeaders(request);
  const method = request.method.toUpperCase();
  const body = request.body;
  const carries =
    method !== 'GET' && method !== 'HEAD' && Buffer.isBuffer(body);
  return new Request(url, {
    method,
    headers,
    ...(carries ? { body: new Uint8Array(body) } : {}),
  });
}
