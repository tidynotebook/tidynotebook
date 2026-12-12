import { createHmac, randomUUID } from 'node:crypto';
import {
  normalizeNotificationField,
  type ChannelAdapter,
  type ChannelConfig,
  type NotificationService,
  type NotificationServiceField,
} from '@tidynotebook/core';
import { readProperty } from '../values.ts';
import type { ChannelTransport } from './transport.ts';

type ServiceSettings = {
  public: ChannelConfig;
  secret: Readonly<Record<string, string | null>>;
};

function validValue(field: NotificationServiceField, value: unknown) {
  if ((value === undefined || value === null) && field.optional) return null;
  const normalized = normalizeNotificationField(field, value);
  if (normalized === null) throw new Error(field.invalid);
  return normalized;
}

export function serviceSettings(
  service: NotificationService,
  changes: unknown,
  previous?: { public: unknown; secret: unknown },
): ServiceSettings {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes))
    throw new Error('Enter the channel settings.');
  if (
    Object.keys(changes).some(
      (key) => !service.fields.some((field) => field.key === key),
    )
  )
    throw new Error('This channel has an unknown field.');

  const publicConfig: Record<string, string> = {};
  const secret: Record<string, string | null> = {};
  let changedDestination = false;
  for (const field of service.fields) {
    if (field.secret && !field.destination) continue;
    const saved = readProperty(
      field.secret ? previous?.secret : previous?.public,
      field.key,
    );
    const supplied = readProperty(changes, field.key);
    const input =
      supplied === undefined
        ? (saved ??
          (typeof field.initial === 'string' ? field.initial : undefined))
        : supplied;
    const value = validValue(field, input);
    if (field.secret) secret[field.key] = value;
    else if (value !== null) publicConfig[field.key] = value;
    if (field.destination && value !== saved) changedDestination = true;
  }
  for (const field of service.fields) {
    if (!field.secret || field.destination) continue;
    const supplied = readProperty(changes, field.key);
    const value =
      supplied === undefined && !changedDestination
        ? readProperty(previous?.secret, field.key)
        : supplied;
    secret[field.key] = validValue(field, value);
  }
  return { public: publicConfig, secret };
}

export function createServiceAdapter(
  service: NotificationService,
  origin: string,
  transport: ChannelTransport,
): ChannelAdapter<AbortSignal> {
  return {
    kind: service.kind,
    capabilities: { badge: false, replaceByTag: false, priority: false },
    validate: (input) => serviceSettings(service, input),
    async send(message, input, signal, deliveryId) {
      const click = URL.parse(message.url, origin);
      if (!click || click.origin !== origin || click.username || click.password)
        return { kind: 'refused', reason: 'The task address is invalid.' };
      let request;
      let allowPrivateHost;
      try {
        const config = serviceSettings(service, {}, input);
        request = service.build(
          (key) => config.public[key] ?? config.secret[key] ?? '',
          message,
          click.href,
        );
        const destination = new URL(request.url).origin;
        allowPrivateHost = service.fields.some((field) => {
          const server = config.public[field.key] ?? config.secret[field.key];
          return (
            field.destination &&
            typeof server === 'string' &&
            destination === URL.parse(server)?.origin
          );
        });
      } catch {
        return { kind: 'refused', reason: 'Check the channel settings.' };
      }
      const headers = { ...request.headers };
      if (service.kind === 'webhook' || request.signingSecret) {
        headers['webhook-id'] = deliveryId ?? randomUUID();
      }
      if (request.signingSecret) {
        const timestamp = String(Math.floor(Date.now() / 1000));
        const signature = createHmac(
          'sha256',
          Buffer.from(request.signingSecret.slice(6), 'base64'),
        )
          .update(headers['webhook-id'] + '.' + timestamp + '.' + request.body)
          .digest('base64');
        headers['webhook-timestamp'] = timestamp;
        headers['webhook-signature'] = 'v1,' + signature;
      }
      return transport(
        {
          kind: service.kind,
          allowPrivateHost,
          url: request.url,
          headers,
          body: Buffer.from(request.body),
          response: service.response,
        },
        signal,
      );
    },
  };
}
