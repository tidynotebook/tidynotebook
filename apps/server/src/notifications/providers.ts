import { notificationServices, type ChannelAdapter } from '@tidynotebook/core';
import type { ChannelProviders } from '../routes/notification-channels.ts';
import type { NotificationSettings } from './settings.ts';
import { createChannelTransport } from './transport.ts';
import { createServiceAdapter } from './service.ts';
import { createWebPushAdapter } from './web-push.ts';

export function notificationProviders(
  settings: NotificationSettings,
  origin: string,
) {
  const transport = createChannelTransport(settings.privateHosts);
  const push =
    settings.vapid && createWebPushAdapter(settings.vapid, transport);
  const adapters: ChannelAdapter<AbortSignal>[] = notificationServices.map(
    (service) => createServiceAdapter(service, origin, transport),
  );
  if (push) adapters.push(push);
  const providers: ChannelProviders = {
    supports: (kind) => adapters.some((adapter) => adapter.kind === kind),
    pushKey: settings.vapid?.publicKey ?? null,
    ...(push
      ? { validatePush: (input: unknown) => push.validate(input).secret }
      : {}),
    async test(channel, sealedValue) {
      const adapter = adapters.find((a) => a.kind === channel.kind);
      if (!adapter) return 'unavailable';
      try {
        const secret: unknown = JSON.parse(sealedValue);
        const result = await adapter.send(
          {
            title: 'Test notification',
            body: 'Notifications work on this device.',
            url: '/',
            tag: 'tidy-notebook-test',
            timestamp: Date.now(),
            priority: 4,
          },
          { public: channel.publicConfig, secret },
          AbortSignal.timeout(20_000),
        );
        return result.kind === 'accepted' ? 'sent' : 'failed';
      } catch {
        return 'failed';
      }
    },
  };
  return { adapters, providers };
}
