import { randomUUID } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import {
  notificationService,
  type AccountTransaction,
  type ChannelConfig,
  type NotificationChannel,
  type SavedChannel,
  type WorkspaceAdminStore,
} from '@tidynotebook/core';
import { requireSessionActor } from '../auth/actor.ts';
import type { Seal } from '../auth/seal.ts';
import type { HandlerMap, HandlerResult } from '../plugins/register.ts';
import { AccountPlanError } from '../plugins/database-refusal.ts';
import { ForbiddenError, NotFoundError } from '../plugins/problem.ts';
import { serviceSettings } from '../notifications/service.ts';
import { readProperty } from '../values.ts';
import { readText } from './files.ts';

export type ChannelProviders = {
  supports(kind: NotificationChannel['kind']): boolean;
  readonly pushKey: string | null;
  validatePush?(input: unknown): unknown;
  test(
    channel: NotificationChannel,
    secret: string,
  ): Promise<'sent' | 'unavailable' | 'failed'>;
};

function json(body: unknown, status = 200): HandlerResult {
  return { status, body, mediaType: 'application/json' };
}

function cleanName(body: unknown): string {
  const name = readText(body, 'name').trim();
  if (!name) throw new ForbiddenError('Enter a channel name.');
  return name;
}

function httpsUrl(text: string): URL {
  const url = URL.parse(text);
  if (
    !url ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash
  )
    throw new ForbiddenError(
      'Enter an HTTPS address without sign-in details or a fragment.',
    );
  return url;
}
function inputFields(body: unknown, kind: string): unknown {
  const fields = readProperty(body, 'fields');
  const legacyConfig = readProperty(body, 'publicConfig');
  const legacyToken = readProperty(body, 'accessToken');
  if (legacyConfig === undefined && legacyToken === undefined) return fields;
  if (kind !== 'ntfy' || fields !== undefined)
    throw new ForbiddenError('Use the fields for this service.');
  return {
    ...(legacyConfig && typeof legacyConfig === 'object' ? legacyConfig : {}),
    ...(legacyToken === undefined ? {} : { accessToken: legacyToken }),
  };
}

function configuredService(
  kind: string,
  fields: unknown,
  previous?: { public: unknown; secret: unknown },
) {
  const service = notificationService(kind);
  if (!service) throw new ForbiddenError('This channel type is unavailable.');
  try {
    const settings = serviceSettings(service, fields, previous);
    return {
      publicConfig: settings.public,
      secret: JSON.stringify(settings.secret),
    };
  } catch (error) {
    throw new ForbiddenError(
      error instanceof Error ? error.message : 'Check the channel settings.',
    );
  }
}

function readSecret(value: string | null): unknown {
  try {
    return value === null ? null : JSON.parse(value);
  } catch {
    return null;
  }
}

function sameFields(left: ChannelConfig, right: ChannelConfig): boolean {
  return (
    Object.keys(left).length === Object.keys(right).length &&
    Object.entries(left).every(([key, value]) => right[key] === value)
  );
}

function newChannel(
  id: string,
  kind: NotificationChannel['kind'],
  name: string,
  publicConfig: ChannelConfig,
  showTaskName: boolean,
): NotificationChannel {
  return {
    id,
    kind,
    name,
    publicConfig,
    showTaskName,
    enabled: true,
    revision: 1,
    lastSuccess: null,
    failureCount: 0,
    disabledReason: null,
  };
}

function channelInput(body: unknown, defaultShowName = true) {
  const kind = readText(body, 'kind');
  const settings = configuredService(kind, inputFields(body, kind));
  const showTaskName = readProperty(body, 'showTaskName');
  return {
    channel: newChannel(
      randomUUID(),
      kind,
      cleanName(body),
      settings.publicConfig,
      typeof showTaskName === 'boolean' ? showTaskName : defaultShowName,
    ),
    secret: settings.secret,
  };
}

async function readChannel(
  tx: AccountTransaction,
  id: string,
): Promise<SavedChannel> {
  const row = await tx.channels().read(id);
  if (!row) throw new NotFoundError();
  return row;
}

export function createNotificationChannelHandlers(
  store: WorkspaceAdminStore,
  seal: Seal,
  providers: ChannelProviders,
): HandlerMap {
  function account<T>(
    request: FastifyRequest,
    run: (tx: AccountTransaction) => Promise<T>,
  ) {
    return store.account(requireSessionActor(request).actor, run);
  }
  return {
    listNotificationChannels: async (request) => {
      const channels = await account(request, (tx) => tx.channels().list());
      return request.headers['x-notesapp-notification-services'] === '1'
        ? json({ channels, serviceChannels: true })
        : json({
            channels: channels.filter(
              ({ kind }) => kind === 'ntfy' || kind === 'webpush',
            ),
          });
    },
    getPushKey: async (request) => {
      requireSessionActor(request);
      return json({ publicKey: providers.pushKey });
    },
    createNotificationChannel: async (request) =>
      account(request, async (tx) => {
        await tx.lockSettings();
        const value = channelInput(
          request.body,
          (await tx.preferences()).tasks.showTaskName,
        );
        const channel = providers.supports(value.channel.kind)
          ? value.channel
          : {
              ...value.channel,
              enabled: false,
              disabledReason: 'This channel type is unavailable.',
            };
        await tx.channels().add({
          channel,
          sealedConfig: seal.seal(value.secret),
        });
        return json(channel, 201);
      }),
    deleteNotificationChannel: async (request) =>
      account(request, async (tx) => {
        if (
          !(await tx.channels().remove(readText(request.params, 'channelId')))
        )
          throw new NotFoundError();
        return json({ removed: true });
      }),
    updateNotificationChannel: async (request) =>
      account(request, async (tx) => {
        await tx.lockSettings();
        const { channel, sealedConfig } = await readChannel(
          tx,
          readText(request.params, 'channelId'),
        );
        const body = request.body;
        const name =
          readProperty(body, 'name') === undefined
            ? channel.name
            : cleanName(body);
        const fields = inputFields(body, channel.kind);
        if (channel.kind === 'webpush' && fields !== undefined)
          throw new ForbiddenError(
            'Renew the push subscription on its browser.',
          );
        const previousSecret =
          fields === undefined ? null : seal.open(sealedConfig);
        const settings =
          fields === undefined
            ? undefined
            : configuredService(channel.kind, fields, {
                public: channel.publicConfig,
                secret: readSecret(previousSecret),
              });
        const publicConfig = settings?.publicConfig ?? channel.publicConfig;
        const changedSecret =
          settings !== undefined && settings.secret !== previousSecret;
        const nextSeal = changedSecret
          ? seal.seal(settings.secret)
          : sealedConfig;
        const enabled = readProperty(body, 'enabled'),
          showTaskName = readProperty(body, 'showTaskName');
        if (enabled === true && !providers.supports(channel.kind))
          throw new ForbiddenError('This channel type is unavailable.');
        const channelEnabled =
          typeof enabled === 'boolean' ? enabled : channel.enabled;
        const deliveryChanged =
          channel.enabled !== channelEnabled ||
          !sameFields(publicConfig, channel.publicConfig) ||
          changedSecret;
        const next = {
          ...channel,
          name,
          publicConfig,
          enabled: channelEnabled,
          showTaskName:
            typeof showTaskName === 'boolean'
              ? showTaskName
              : channel.showTaskName,
          revision: channel.revision + Number(deliveryChanged),
          disabledReason: channelEnabled ? null : channel.disabledReason,
        };
        await tx.channels().replace({ channel: next, sealedConfig: nextSeal });
        return json(next);
      }),
    registerPushChannel: async (request) =>
      account(request, async (tx) => {
        if (!providers.pushKey || !providers.supports('webpush'))
          throw new ForbiddenError('Web Push is off on this installation.');
        const body = request.body,
          id = readText(body, 'id'),
          keys = readProperty(body, 'keys');
        const auth = readText(keys, 'auth'),
          p256dh = readText(keys, 'p256dh');
        if (
          !/^[A-Za-z0-9_-]{22}$/.test(auth) ||
          !/^[A-Za-z0-9_-]{87}$/.test(p256dh) ||
          Buffer.from(p256dh, 'base64url')[0] !== 4
        )
          throw new ForbiddenError('The push subscription keys are invalid.');
        const saved = {
          endpoint: httpsUrl(readText(body, 'endpoint')).href,
          keys: { auth, p256dh },
        };
        let secret: string;
        try {
          secret = JSON.stringify(
            providers.validatePush ? providers.validatePush(body) : saved,
          );
        } catch {
          throw new ForbiddenError('The push subscription is invalid.');
        }
        const browser = readText(body, 'browser');
        await tx.lockSettings();
        const previous = await tx.channels().read(id);
        if (!previous && readProperty(body, 'renewOnly') === true)
          throw new NotFoundError();
        if (previous && previous.channel.kind !== 'webpush')
          throw new ForbiddenError('This channel uses another service.');
        if (
          previous &&
          seal.open(previous.sealedConfig) === secret &&
          'browser' in previous.channel.publicConfig &&
          previous.channel.publicConfig.browser === browser
        )
          return json(previous.channel);
        const channel = previous
          ? {
              ...previous.channel,
              publicConfig: { browser },
              enabled:
                previous.channel.disabledReason !== null ||
                previous.channel.enabled,
              revision:
                previous.channel.revision +
                Number(
                  seal.open(previous.sealedConfig) !== secret ||
                    (!previous.channel.enabled &&
                      previous.channel.disabledReason !== null),
                ),
              disabledReason: null,
              failureCount: 0,
            }
          : newChannel(
              id,
              'webpush',
              cleanName(body),
              { browser },
              (await tx.preferences()).tasks.showTaskName,
            );
        const value = { channel, sealedConfig: seal.seal(secret) };
        if (previous) await tx.channels().replace(value);
        else await tx.channels().add(value);
        return json(channel);
      }),
    testNotificationChannel: async (request) => {
      const candidate = await account(request, async (tx) => {
        const id = readProperty(request.body, 'channelId');
        const external =
          (await tx.standing()).controls.planLimits?.externalReminders !==
          false;
        if (typeof id !== 'string') {
          const value = channelInput(request.body);
          if (!external && value.channel.kind !== 'webpush')
            throw new AccountPlanError('reminder_service_off');
          return value;
        }
        const { channel, sealedConfig } = await readChannel(tx, id);
        if (!external && channel.kind !== 'webpush')
          throw new AccountPlanError('reminder_service_off');
        const secret = seal.open(sealedConfig);
        const fields = readProperty(request.body, 'fields');
        if (fields !== undefined) {
          const settings = configuredService(channel.kind, fields, {
            public: channel.publicConfig,
            secret: readSecret(secret),
          });
          return {
            channel: { ...channel, publicConfig: settings.publicConfig },
            secret: settings.secret,
          };
        }
        if (secret !== null) return { channel, secret };
        if (channel.enabled)
          await tx.channels().replace({
            channel: {
              ...channel,
              enabled: false,
              disabledReason: 'credentials_unavailable',
              revision: channel.revision + 1,
            },
            sealedConfig,
          });
        return null;
      });
      return json({
        result: candidate
          ? await providers.test(candidate.channel, candidate.secret)
          : 'failed',
      });
    },
  };
}
