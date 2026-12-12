import type { LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { request } from 'node:https';
import type { RequestOptions } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import ipaddr from 'ipaddr.js';
import type { NotificationService, SendResult } from '@tidynotebook/core';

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
        : /^\d+(?:\.\d+)?$/.test(retryAfter)
          ? Math.ceil(Number(retryAfter))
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
  readonly response?: NotificationService['response'];
}

export type ChannelTransport = (
  input: ChannelRequest,
  signal: AbortSignal,
  beforeRequest?: () => Promise<void | (() => Promise<void>)>,
) => Promise<SendResult>;

class RefusedAddress extends Error {}

export async function channelReply(
  response: IncomingMessage,
  classify?: NotificationService['response'],
): Promise<SendResult> {
  const status = response.statusCode ?? 500;
  const fallback = channelResponse(status, response.headers['retry-after']);
  if (
    !classify ||
    status < 200 ||
    (status >= 300 && status < 400) ||
    status >= 500
  ) {
    response.destroy();
    return fallback;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of response) {
      if (!Buffer.isBuffer(chunk) || (size += chunk.length) > 16_384) {
        response.destroy();
        return fallback.kind === 'accepted'
          ? {
              kind: 'refused',
              reason:
                'The notification service returned a response that is too large.',
            }
          : fallback;
      }
      chunks.push(chunk);
    }
    return (
      classify({
        status,
        body: Buffer.concat(chunks, size).toString('utf8'),
        header(name) {
          const value = response.headers[name.toLowerCase()];
          return typeof value === 'string' ? value : undefined;
        },
      }) ?? fallback
    );
  } catch {
    return fallback.kind === 'accepted' ? { kind: 'retry' } : fallback;
  }
}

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
  openRequest: (
    url: URL,
    options: RequestOptions,
    onResponse: (response: IncomingMessage) => void,
  ) => ClientRequest = request,
): ChannelTransport {
  return async (input, signal, beforeRequest) => {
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
    const preSendFailure = (): SendResult => ({
      kind: 'retry',
      failure: signal.aborted ? 'timeout' : 'network',
    });
    if (signal.aborted) return preSendFailure();
    return new Promise<SendResult>((resolve, reject) => {
      let preparing = false;
      const outgoing = openRequest(
        url,
        {
          method: 'POST',
          agent: false,
          lookup: channelLookup(allowPrivate),
          headers: input.headers,
          signal,
        },
        (response) => {
          const statusCode = response.statusCode;
          void channelReply(response, input.response).then((result) =>
            resolve({ ...result, statusCode }),
          );
        },
      );
      outgoing.on('error', (error) => {
        if (!preparing)
          resolve(error instanceof RefusedAddress ? refused : preSendFailure());
      });
      if (!beforeRequest) {
        outgoing.end(input.body);
        return;
      }
      // Keep the request body out of the socket until TLS and the claim check are complete.
      outgoing.once('socket', (socket) => {
        socket.once('secureConnect', () => {
          if (signal.aborted || outgoing.destroyed) {
            resolve(preSendFailure());
            return;
          }
          preparing = true;
          void beforeRequest()
            .then(async (cancel) => {
              if (signal.aborted || outgoing.destroyed) {
                await cancel?.();
                resolve(preSendFailure());
              } else {
                preparing = false;
                outgoing.end(input.body);
              }
            })
            .catch((error: unknown) => {
              outgoing.destroy();
              reject(error);
            });
        });
      });
    });
  };
}
