import {
  deleteNotificationChannel,
  getPushKey,
  registerPushChannel,
} from '@tidynotebook/api-client';
import { deviceName } from '../lib/sessions.ts';

const key = 'tidy-notebook.push-channel';
function binding() {
  let parts: string[] | undefined;
  try {
    parts = localStorage.getItem(key)?.split('/');
  } catch {
    return null;
  }
  return parts &&
    (parts.length === 2 || (parts.length === 3 && parts[2] === 'remove')) &&
    parts[0] &&
    parts[1]
    ? { account: parts[0], id: parts[1], removing: parts[2] === 'remove' }
    : null;
}

/** Whether the person blocked notifications for this site in this browser. */
export function notificationsBlocked() {
  return (
    typeof Notification !== 'undefined' && Notification.permission === 'denied'
  );
}

export function pushSupported() {
  return (
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    typeof PushManager !== 'undefined' &&
    typeof Notification !== 'undefined'
  );
}

export function deviceChannelId(account: string) {
  if (!pushSupported()) return null;
  const current = binding();
  return current?.account === account && !current.removing ? current.id : null;
}

async function unsubscribe() {
  const reg = await navigator.serviceWorker?.getRegistration();
  const subscription = await reg?.pushManager?.getSubscription();
  if (subscription) await subscription.unsubscribe();
}

/**
 * Forgets the channel and leaves its row on the server. This browser gave up
 * the subscription, so the next push to the row turns it off.
 */
export function dropPushChannel() {
  try {
    localStorage.removeItem(key);
  } catch {
    // A page with no storage holds no channel.
  }
}

async function removeBinding() {
  const current = binding();
  if (!current) return;
  // Keep the removal across an offline sign-out until the server answers.
  localStorage.setItem(key, current.account + '/' + current.id + '/remove');
  await unsubscribe();
  const result = await deleteNotificationChannel({
    path: { channelId: current.id },
    signal: AbortSignal.timeout(8000),
  });
  if (!result.data && result.response?.status !== 404)
    throw new Error('The channel removal will continue when you are online.');
  localStorage.removeItem(key);
}

let tail = Promise.resolve();
function enqueue(operation: () => Promise<void>) {
  const result = tail.then(() =>
    navigator.locks ? navigator.locks.request(key, operation) : operation(),
  );
  tail = result.catch(() => undefined);
  return result;
}
export function forgetPushChannel() {
  return enqueue(removeBinding);
}

export function syncPushChannel(account: string, subscribe: boolean) {
  if (!pushSupported())
    return subscribe
      ? Promise.reject(
          new Error('This browser does not support notifications.'),
        )
      : Promise.resolve();
  // Request permission during the tap, before a pending renewal takes its turn.
  const permission =
    subscribe && Notification.permission !== 'granted'
      ? Notification.requestPermission()
      : Promise.resolve(Notification.permission);
  return enqueue(async () => {
    if (subscribe && (await permission) !== 'granted')
      throw new Error('Allow notifications in the settings of your browser.');
    await updatePushChannel(account, subscribe);
  });
}

/** Ends the channel. Only a session of its account can remove its row. */
async function leaveChannel(isOwn: boolean) {
  if (isOwn) return removeBinding();
  await unsubscribe();
  dropPushChannel();
}

async function updatePushChannel(account: string, subscribe: boolean) {
  let current = binding();
  if (!subscribe && !current) return;
  if (current && (current.removing || current.account !== account)) {
    await leaveChannel(current.account === account);
    current = null;
    if (!subscribe) return;
  }
  if (Notification.permission !== 'granted') {
    if (current) await removeBinding();
    return;
  }
  const { data } = await getPushKey();
  if (!data?.publicKey) {
    if (subscribe) throw new Error('Web Push is off on this installation.');
    return;
  }
  const publicKey = Uint8Array.from(
    atob(data.publicKey.replaceAll('-', '+').replaceAll('_', '/')),
    (char) => char.charCodeAt(0),
  );
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg?.active)
    throw new Error('Open the app again to finish setting up notifications.');
  let subscription = await reg.pushManager.getSubscription();
  const previous = subscription?.options.applicationServerKey;
  if (
    subscription &&
    (!current ||
      current.account !== account ||
      !previous ||
      !new Uint8Array(previous).every((v, i) => publicKey[i] === v) ||
      previous.byteLength !== publicKey.length)
  ) {
    await subscription.unsubscribe();
    subscription = null;
  }
  const name = deviceName(navigator.userAgent);
  const id = current?.account === account ? current.id : crypto.randomUUID();
  const register = async (value: PushSubscription) => {
    const keys = value.toJSON().keys;
    const auth = keys?.['auth'],
      p256dh = keys?.['p256dh'];
    if (!auth || !p256dh)
      throw new Error('The browser did not give a push subscription.');
    return registerPushChannel({
      body: {
        id,
        name,
        browser: name,
        endpoint: value.endpoint,
        keys: { auth, p256dh },
        renewOnly: !subscribe,
      },
    });
  };
  const newSubscription = async () => {
    const timeout = Promise.withResolvers<never>();
    const timer = setTimeout(
      () =>
        timeout.reject(
          new Error('The browser did not finish the subscription. Try again.'),
        ),
      20_000,
    );
    try {
      return await Promise.race([
        reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: publicKey,
        }),
        timeout.promise,
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
  subscription ??= await newSubscription();
  let saved = await register(subscription);
  if (saved.data?.disabledReason) {
    await subscription.unsubscribe();
    subscription = await newSubscription();
    saved = await register(subscription);
  }
  if (!subscribe && saved.response?.status === 404) {
    await subscription.unsubscribe();
    localStorage.removeItem(key);
    return;
  }
  if (!saved.data) throw new Error('The push subscription could not be saved.');
  localStorage.setItem(key, account + '/' + id);
}
