import {
  deleteNotificationChannel,
  getPushKey,
  registerPushChannel,
} from '@notesapp/api-client';

const key = 'tidy-notebook.push-channel';
function binding() {
  let parts: string[] | undefined;
  try {
    parts = localStorage.getItem(key)?.split('/');
  } catch {
    return null;
  }
  return parts?.length === 2 && parts[0] && parts[1]
    ? { account: parts[0], id: parts[1] }
    : null;
}

export function pushSupported() {
  return (
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    typeof PushManager !== 'undefined' &&
    typeof Notification !== 'undefined'
  );
}

function browserName() {
  const agent = navigator.userAgent;
  if (agent.includes('Edg/')) return 'Edge';
  if (agent.includes('Firefox/') || agent.includes('FxiOS/')) return 'Firefox';
  if (agent.includes('Chrome/') || agent.includes('CriOS/')) return 'Chrome';
  if (agent.includes('Safari/')) return 'Safari';
  return 'Browser';
}

export function deviceChannelId(account: string) {
  if (!pushSupported()) return null;
  const current = binding();
  return current?.account === account ? current.id : null;
}

async function removeBinding() {
  if (!pushSupported()) return;
  const current = binding();
  if (!current) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const subscription = await reg?.pushManager.getSubscription();
  if (subscription) await subscription.unsubscribe();
  try {
    await deleteNotificationChannel({ path: { channelId: current.id } });
  } finally {
    localStorage.removeItem(key);
  }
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

async function updatePushChannel(account: string, subscribe: boolean) {
  const current = binding();
  if (!subscribe && !current) return;
  if (current && current.account !== account) {
    await removeBinding();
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
  const name = browserName();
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
  const newSubscription = () =>
    reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: publicKey,
    });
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
