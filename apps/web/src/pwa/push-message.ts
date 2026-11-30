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
  await Promise.all([
    scope.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.tag,
      data: payload.url,
    }),
    (badge === null
      ? undefined
      : badge === 0
        ? scope.navigator.clearAppBadge?.()
        : scope.navigator.setAppBadge?.(badge)
    )?.catch(() => undefined) ?? Promise.resolve(),
  ]);
}
