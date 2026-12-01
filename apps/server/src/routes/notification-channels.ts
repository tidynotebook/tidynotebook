import { randomUUID } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type {
  AccountTransaction,
  ChannelConfig,
  NotificationChannel,
  SavedChannel,
  WorkspaceAdminStore,
} from '@notesapp/core';
import { requireSessionActor } from '../auth/actor.ts';
import type { Seal } from '../auth/seal.ts';
import type { HandlerMap, HandlerResult } from '../plugins/register.ts';
import { ForbiddenError, NotFoundError } from '../plugins/problem.ts';
import { ntfyDestination, ntfyToken } from '../notifications/ntfy.ts';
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
function ntfyConfig(body: unknown) {
  try {
    return ntfyDestination(readProperty(body, 'publicConfig'));
  } catch (error) {
    throw new ForbiddenError(
      error instanceof Error
        ? error.message
        : 'Check the ntfy channel settings.',
    );
  }
}
function accessToken(body: unknown) {
  const value = readProperty(body, 'accessToken');
  if (value === undefined) return undefined;
  try {
    return ntfyToken(value);
  } catch {
    throw new ForbiddenError('Enter a valid access token.');
  }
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

function ntfyInput(body: unknown, defaultShowName = true) {
  const token = accessToken(body);
  return {
    channel: newChannel(
      randomUUID(),
      'ntfy',
      cleanName(body),
      ntfyConfig(body),
      typeof readProperty(body, 'showTaskName') === 'boolean'
        ? readProperty(body, 'showTaskName') === true
        : defaultShowName,
    ),
    secret: JSON.stringify({
      accessToken: typeof token === 'string' ? token : null,
    }),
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
    listNotificationChannels: async (request) =>
      json({ channels: await account(request, (tx) => tx.channels().list()) }),
    getPushKey: async (request) => {
      requireSessionActor(request);
      return json({ publicKey: providers.pushKey });
    },
    createNotificationChannel: async (request) =>
      account(request, async (tx) => {
        await tx.lockSettings();
        const value = ntfyInput(
          request.body,
          (await tx.preferences()).tasks.showTaskName,
        );
        const channel = providers.supports('ntfy')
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
        const newConfig = readProperty(body, 'publicConfig');
        const token = accessToken(body);
        if (
          channel.kind !== 'ntfy' &&
          (newConfig !== undefined || token !== undefined)
        )
          throw new ForbiddenError(
            'Renew the push subscription on its browser.',
          );
        const publicConfig =
          newConfig === undefined ? channel.publicConfig : ntfyConfig(body);
        const changedHost =
          'server' in publicConfig &&
          'server' in channel.publicConfig &&
          publicConfig.server !== channel.publicConfig.server;
        const nextSeal =
          typeof token === 'string' || token === null || changedHost
            ? seal.seal(
                JSON.stringify({
                  accessToken: typeof token === 'string' ? token : null,
                }),
              )
            : sealedConfig;
        const enabled = readProperty(body, 'enabled'),
          showTaskName = readProperty(body, 'showTaskName');
        if (enabled === true && !providers.supports(channel.kind))
          throw new ForbiddenError('This channel type is unavailable.');
        const channelEnabled =
          typeof enabled === 'boolean' ? enabled : channel.enabled;
        const deliveryChanged =
          channel.enabled !== channelEnabled ||
          ('topic' in publicConfig &&
            'topic' in channel.publicConfig &&
            (changedHost ||
              publicConfig.topic !== channel.publicConfig.topic)) ||
          (nextSeal !== sealedConfig &&
            seal.open(nextSeal) !== seal.open(sealedConfig));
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
        if (typeof id !== 'string') return ntfyInput(request.body);
        const { channel, sealedConfig } = await readChannel(tx, id);
        const secret = seal.open(sealedConfig);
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
