import {
  normalizeNotificationField,
  type ChannelAdapter,
  type ChannelConfig,
  type NotificationService,
  type NotificationServiceField,
} from '@notesapp/core';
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
    if (field.secret) continue;
    const saved = readProperty(previous?.public, field.key);
    const supplied = readProperty(changes, field.key);
    const input =
      supplied === undefined
        ? (saved ??
          (typeof field.initial === 'string' ? field.initial : undefined))
        : supplied;
    const value = validValue(field, input);
    if (value !== null) publicConfig[field.key] = value;
    if (field.destination && value !== saved) changedDestination = true;
  }
  for (const field of service.fields) {
    if (!field.secret) continue;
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
    capabilities: { badge: false, replaceByTag: false, priority: true },
    validate: (input) => serviceSettings(service, input),
    async send(message, input, signal) {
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
          const server = config.public[field.key];
          return (
            field.destination &&
            server !== undefined &&
            destination === URL.parse(server)?.origin
          );
        });
      } catch {
        return { kind: 'refused', reason: 'Check the channel settings.' };
      }
      return transport(
        {
          ...request,
          kind: service.kind,
          allowPrivateHost,
          body: Buffer.from(request.body),
        },
        signal,
      );
    },
  };
}
