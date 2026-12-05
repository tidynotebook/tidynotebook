import { createHash, ECDH } from 'node:crypto';
import { generateRequestDetails } from 'web-push';
import type { ChannelAdapter } from '@notesapp/core';
import { readProperty } from '../values.ts';
import type { VapidSettings } from './settings.ts';
import type { ChannelTransport } from './transport.ts';

const reminderLifetimeSeconds = 12 * 60 * 60;

function subscription(input: unknown) {
  const endpoint = readProperty(input, 'endpoint'),
    keys = readProperty(input, 'keys');
  const auth = readProperty(keys, 'auth'),
    p256dh = readProperty(keys, 'p256dh');
  const url = typeof endpoint === 'string' ? URL.parse(endpoint) : null;
  if (
    !url ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    typeof auth !== 'string' ||
    !/^[A-Za-z0-9_-]{22}$/.test(auth) ||
    typeof p256dh !== 'string' ||
    !/^[A-Za-z0-9_-]{87}$/.test(p256dh) ||
    Buffer.from(p256dh, 'base64url')[0] !== 4
  )
    throw new Error('The push subscription is invalid.');
  ECDH.convertKey(Buffer.from(p256dh, 'base64url'), 'prime256v1');
  return { endpoint: url.href, keys: { auth, p256dh } };
}

export function createWebPushAdapter(
  vapid: VapidSettings,
  transport: ChannelTransport,
): ChannelAdapter<AbortSignal> {
  return {
    kind: 'webpush',
    capabilities: { badge: true, replaceByTag: true, priority: false },
    validate(input) {
      const browser = readProperty(input, 'browser');
      if (typeof browser !== 'string') throw new Error('Enter a browser name.');
      return {
        public: { browser },
        secret: {
          ...subscription(input),
          applicationServerKey: vapid.publicKey,
        },
      };
    },
    async send(message, config, signal, deliveryId, beforeRequest) {
      if (
        readProperty(config.secret, 'applicationServerKey') !== vapid.publicKey
      )
        return {
          kind: 'gone',
          reason: 'Subscribe to notifications again on this browser.',
        };
      const elapsed =
        message.timestamp === undefined
          ? 0
          : Math.max(0, Date.now() - message.timestamp);
      const ttl = reminderLifetimeSeconds - Math.ceil(elapsed / 1000);
      if (ttl <= 0) return { kind: 'retry' };
      let details;
      try {
        const topic = deliveryId
          ? createHash('sha256')
              .update(deliveryId)
              .digest('base64url')
              .slice(0, 32)
          : undefined;
        details = generateRequestDetails(
          subscription(config.secret),
          JSON.stringify(topic ? { ...message, tag: topic } : message),
          {
            TTL: ttl,
            urgency: 'high',
            vapidDetails: vapid,
            ...(topic ? { topic } : {}),
          },
        );
      } catch {
        return {
          kind: 'gone',
          reason: 'Subscribe to notifications again on this browser.',
        };
      }
      return transport(
        {
          kind: 'webpush',
          url: details.endpoint,
          headers: details.headers,
          body: details.body,
        },
        signal,
        beforeRequest,
      );
    },
  };
}
