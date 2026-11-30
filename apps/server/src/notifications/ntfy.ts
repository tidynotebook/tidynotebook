import type { ChannelAdapter } from '@notesapp/core';
import { readProperty } from '../values.ts';
import type { ChannelTransport } from './transport.ts';

export function ntfyDestination(input: unknown) {
  const server = readProperty(input, 'server');
  const topic = readProperty(input, 'topic');
  const url = typeof server === 'string' ? URL.parse(server) : null;
  if (
    !url ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.href !== url.origin + '/'
  )
    throw new Error('Enter the root HTTPS address of the ntfy server.');
  if (typeof topic !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(topic))
    throw new Error(
      'Use letters, numbers, underscores or hyphens for the topic.',
    );
  return { server: url.origin, topic };
}

export function ntfyToken(value: unknown) {
  if (value == null) return null;
  if (
    typeof value !== 'string' ||
    !/^[A-Za-z0-9._~+/-]+=*$/.test(value) ||
    value.length > 2048
  )
    throw new Error('Enter a valid access token.');
  return value;
}

export function createNtfyAdapter(
  origin: string,
  transport: ChannelTransport,
): ChannelAdapter<AbortSignal> {
  return {
    kind: 'ntfy',
    capabilities: { badge: false, replaceByTag: false, priority: true },
    validate(input) {
      return {
        public: ntfyDestination(readProperty(input, 'publicConfig')),
        secret: { accessToken: ntfyToken(readProperty(input, 'accessToken')) },
      };
    },
    async send(message, config, signal) {
      let destination, token;
      try {
        destination = ntfyDestination(config.public);
        token = ntfyToken(readProperty(config.secret, 'accessToken'));
      } catch {
        return { kind: 'refused', reason: 'Check the ntfy channel settings.' };
      }
      const click = URL.parse(message.url, origin);
      if (!click || click.origin !== origin || click.username || click.password)
        return { kind: 'refused', reason: 'The task address is invalid.' };
      return transport(
        {
          kind: 'ntfy',
          url: destination.server + '/',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: 'Bearer ' + token } : {}),
          },
          body: Buffer.from(
            JSON.stringify({
              topic: destination.topic,
              title: message.title,
              message: message.body,
              priority: ({ 1: 5, 2: 4, 3: 3, 4: 3 } as const)[message.priority],
              click: click.href,
            }),
          ),
        },
        signal,
      );
    },
  };
}
