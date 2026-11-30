import { notificationAddress } from './routing.ts';

export interface PushScope {
  readonly location: { readonly origin: string };
  readonly registration: {
    showNotification(
      title: string,
      options: NotificationOptions,
    ): Promise<void>;
  };
  readonly navigator: {
    setAppBadge?(count: number): Promise<void>;
    clearAppBadge?(): Promise<void>;
  };
}
export async function showPushMessage(
  payload: unknown,
  scope: PushScope,
  images: { icon: string; badge: string },
): Promise<void> {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !('title' in payload) ||
    typeof payload.title !== 'string' ||
    !('body' in payload) ||
    typeof payload.body !== 'string' ||
    !('tag' in payload) ||
    typeof payload.tag !== 'string' ||
    !('url' in payload) ||
    !notificationAddress(payload.url, scope.location.origin)
  )
    return;
  const badge =
    'badge' in payload &&
    typeof payload.badge === 'number' &&
    Number.isSafeInteger(payload.badge) &&
    payload.badge >= 0
      ? payload.badge
      : null;
  const options = {
    ...images,
    body: payload.body,
    tag: payload.tag,
    data: payload.url,
    requireInteraction: true,
    renotify: false,
    ...('timestamp' in payload &&
    typeof payload.timestamp === 'number' &&
    Number.isSafeInteger(payload.timestamp)
      ? { timestamp: payload.timestamp }
      : {}),
  };
  await Promise.all([
    scope.registration.showNotification(payload.title, options),
    (badge === null
      ? undefined
      : badge === 0
        ? scope.navigator.clearAppBadge?.()
        : scope.navigator.setAppBadge?.(badge)
    )?.catch(() => undefined) ?? Promise.resolve(),
  ]);
}

export type NotificationClients = {
  matchAll(options: { type: 'window'; includeUncontrolled: true }): Promise<
    readonly {
      url: string;
      focus(): Promise<unknown>;
      navigate(url: string): Promise<unknown>;
    }[]
  >;
  openWindow(url: string): Promise<unknown>;
};
export async function openNotification(url: URL, clients: NotificationClients) {
  const windows = await clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });
  const client = windows.find(
    (window) => new URL(window.url).origin === url.origin,
  );
  if (!client) return clients.openWindow(url.href);
  await client.focus();
  return client.navigate(url.href);
}
