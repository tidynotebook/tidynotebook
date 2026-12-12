import { recordNotificationReceipt } from '@tidynotebook/api-client';
import { notificationAddress } from './routing.ts';
import type { DisplayReminder } from './reminder-displays.ts';

export interface PushScope {
  readonly location: { readonly origin: string };
  readonly receiptTransport?: typeof fetch;
  readonly registration: {
    getNotifications?(options: { tag: string }): Promise<readonly unknown[]>;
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

async function acknowledge(scope: PushScope, receipt: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  for (let attempt = 0; attempt < 3; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return;
    const result = await recordNotificationReceipt({
      baseUrl: scope.location.origin,
      body: { receipt },
      credentials: 'omit',
      signal: AbortSignal.timeout(Math.min(4_000, remaining)),
      ...(scope.receiptTransport ? { fetch: scope.receiptTransport } : {}),
    }).catch(() => undefined);
    const response = result?.response;
    if (response && response.status < 500 && response.status !== 429) return;
    if (attempt === 2) return;
    const retryAfter = response?.headers.get('retry-after') ?? '';
    const wait = /^\d+$/.test(retryAfter)
      ? Number(retryAfter) * 1000
      : retryAfter
        ? Date.parse(retryAfter) - Date.now()
        : 0;
    const delay = Math.max(
      250 * 2 ** attempt,
      Number.isFinite(wait) ? wait : 0,
    );
    if (Date.now() + delay >= deadline) return;
    await new Promise<void>((resolve) => setTimeout(resolve, delay));
  }
}
export async function showPushMessage(
  payload: unknown,
  scope: PushScope,
  images: { icon: string; badge: string },
  displayReminder?: DisplayReminder,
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
  ) {
    await scope.registration.showNotification('Reminder', {
      ...images,
      body: 'Open Tidy Notebook to check your tasks.',
      data: '/',
      requireInteraction: true,
    });
    return;
  }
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
  const receipt =
    'receipt' in payload &&
    typeof payload.receipt === 'string' &&
    /^[a-f0-9-]{36}\.[A-Za-z0-9_-]{43}$/.test(payload.receipt)
      ? payload.receipt
      : null;
  const { title, tag } = payload;
  // Browsers require a display request for each push, including a repeat.
  const show = async (repeated: boolean) => {
    const visible =
      receipt && !repeated
        ? await scope.registration
            .getNotifications?.({ tag })
            .catch(() => undefined)
        : undefined;
    await scope.registration.showNotification(
      title,
      repeated || (visible?.length ?? 0) > 0
        ? { ...options, silent: true }
        : options,
    );
  };
  const display =
    receipt && displayReminder
      ? displayReminder(
          /^[A-Za-z0-9_-]{32}$/.test(tag) ? tag : receipt.slice(0, 36),
          show,
        )
      : show(false);
  await Promise.all([
    display.then(() => (receipt ? acknowledge(scope, receipt) : undefined)),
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
export async function openNotification(
  url: string,
  clients: NotificationClients,
) {
  const windows = await clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });
  const client = windows.at(0);
  if (!client) return clients.openWindow(url);
  await client.focus();
  return client.navigate(url);
}
