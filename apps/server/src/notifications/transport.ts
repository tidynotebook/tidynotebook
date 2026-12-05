import type { LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import ipaddr from 'ipaddr.js';
import type { SendResult } from '@notesapp/core';

function hostnameOf(url: URL): string {
  return url.hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase();
}

export function channelAddressAllowed(
  address: string,
  allowPrivate: boolean,
): boolean {
  if (!isIP(address)) return false;
  const ip = ipaddr.process(address);
  const range = ip.range();
  if (range === 'private' || range === 'uniqueLocal') return allowPrivate;
  if (range !== 'unicast') return false;
  // IPv6 global unicast addresses occupy 2000::/3. Reject unallocated space.
  return ip.kind() === 'ipv4' || (ip.toByteArray()[0] ?? 0) >>> 5 === 1;
}

export function channelResponse(
  status: number,
  retryAfter: string | undefined,
  now = Date.now(),
): SendResult {
  if (status >= 200 && status < 300) return { kind: 'accepted' };
  if (status === 404 || status === 410)
    return { kind: 'gone', reason: 'This channel no longer exists.' };
  if (status === 408 || status === 429 || status >= 500) {
    const seconds =
      retryAfter === undefined
        ? NaN
        : /^\d+$/.test(retryAfter)
          ? Number(retryAfter)
          : Math.ceil((Date.parse(retryAfter) - now) / 1000);
    if (Number.isFinite(seconds))
      return {
        kind: 'retry',
        afterSeconds: Math.min(43_201, Math.max(1, seconds)),
      };
    return { kind: 'retry' };
  }
  return {
    kind: 'refused',
    reason: 'The notification service refused this message.',
  };
}

export interface ChannelRequest {
  readonly kind: string;
  readonly allowPrivateHost?: boolean;
  readonly url: string;
  readonly body: Buffer;
  readonly headers: Readonly<Record<string, string | number>>;
}

export type ChannelTransport = (
  input: ChannelRequest,
  signal: AbortSignal,
) => Promise<SendResult>;

class RefusedAddress extends Error {}

// Return one checked address to the socket. The URL still supplies the TLS name.
export function channelLookup(
  allowPrivate: boolean,
  resolve: (host: string) => Promise<LookupAddress[]> = (host) =>
    lookup(host, { all: true }),
): LookupFunction {
  return (host, options, callback) => {
    void resolve(host)
      .then((addresses) => {
        const address = addresses[0];
        if (
          !address ||
          !addresses.every((row) =>
            channelAddressAllowed(row.address, allowPrivate),
          )
        )
          throw new RefusedAddress();
        if (options.all) callback(null, [address]);
        else callback(null, address.address, address.family);
      })
      .catch((error: Error) => callback(error, '', 0));
  };
}

export function createChannelTransport(
  privateHosts: readonly string[],
): ChannelTransport {
  return async (input, signal) => {
    const url = URL.parse(input.url);
    if (
      !url ||
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.hash
    )
      return {
        kind: 'refused',
        reason: 'The channel needs a valid HTTPS address.',
      };
    const hostname = hostnameOf(url);
    const allowPrivate =
      input.kind !== 'webpush' &&
      input.allowPrivateHost === true &&
      privateHosts.includes(hostname);
    const refused = {
      kind: 'refused',
      reason: 'The channel address is unavailable.',
    } as const;
    if (isIP(hostname) && !channelAddressAllowed(hostname, allowPrivate))
      return refused;
    return new Promise<SendResult>((resolve) => {
      const outgoing = request(
        url,
        {
          method: 'POST',
          agent: false,
          lookup: channelLookup(allowPrivate),
          headers: input.headers,
          signal,
        },
        (response) => {
          const result = channelResponse(
            response.statusCode ?? 500,
            response.headers['retry-after'],
          );
          response.destroy();
          resolve(result);
        },
      );
      outgoing.on('error', (error) =>
        resolve(error instanceof RefusedAddress ? refused : { kind: 'retry' }),
      );
      outgoing.end(input.body);
    });
  };
}
