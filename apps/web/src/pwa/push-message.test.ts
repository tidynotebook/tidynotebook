import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { createReminderDisplays } from './reminder-displays.ts';
import {
  openNotification,
  showPushMessage,
  type PushScope,
} from './push-message.ts';

await test('a push keeps the tag and the task address and sets or clears the device badge', async () => {
  const notifications: Array<{ title: string; options: NotificationOptions }> =
    [];
  const counts: number[] = [];
  const scope: PushScope = {
    location: { origin: 'https://notes.example' },
    registration: {
      async showNotification(title, options) {
        notifications.push({ title, options });
      },
    },
    navigator: {
      async setAppBadge(n) {
        counts.push(n);
      },
      async clearAppBadge() {
        counts.push(0);
      },
    },
  };
  const id = '67bdf601-59f8-46ea-baaf-4aba4c9298aa';
  const images = { icon: '/icon.png', badge: '/badge.png' };
  const message = {
    timestamp: 1796112900000,
    title: 'Review the agenda',
    body: 'Due tomorrow, 10:00',
    tag: id,
    url: '/w/' + id + '/tasks/upcoming/' + id,
  };
  await showPushMessage({ ...message, badge: 3 }, scope, images);
  assert.deepEqual(notifications, [
    {
      title: message.title,
      options: {
        ...images,
        requireInteraction: true,
        renotify: false,
        timestamp: message.timestamp,
        body: message.body,
        tag: id,
        data: message.url,
      },
    },
  ]);
  await showPushMessage({ ...message, badge: 0 }, scope, images);
  await showPushMessage({ ...message, badge: -1 }, scope, images);
  await showPushMessage(
    { ...message, url: 'https://other.example/' },
    scope,
    images,
  );
  assert.deepEqual(counts, [3, 0]);
  assert.deepEqual(notifications.at(-1), {
    title: 'Reminder',
    options: {
      ...images,
      body: 'Open Tidy Notebook to check your tasks.',
      data: '/',
      requireInteraction: true,
    },
  });
  assert.equal(notifications.length, 4);
  await showPushMessage(
    { ...message, badge: 5 },
    { ...scope, navigator: {} },
    images,
  );
  assert.equal(notifications.length, 5);
});

await test('notification clicks reuse an app window and open one when none exists', async () => {
  const url = 'https://notes.example/w/example/tasks/today';
  const calls: string[] = [];
  const window = {
    url: url,
    focus: async () => {
      calls.push('focus');
    },
    navigate: async (address: string) => {
      calls.push(address);
    },
  };
  let windows = [window];
  const clients = {
    matchAll: async (options: unknown) => {
      assert.deepEqual(options, { type: 'window', includeUncontrolled: true });
      return windows;
    },
    openWindow: async (address: string) => {
      calls.push('open ' + address);
    },
  };
  await openNotification(url, clients);
  windows = [];
  await openNotification(url, clients);
  assert.deepEqual(calls, ['focus', url, 'open ' + url]);
});

await test('the worker reports a receipt after display and retries a temporary receipt failure', async () => {
  const id = '67bdf601-59f8-46ea-baaf-4aba4c9298aa';
  const receipt = id + '.' + 'A'.repeat(43);
  const images = { icon: '/icon.png', badge: '/badge.png' };
  const message = {
    title: 'Reminder',
    body: 'Due today',
    tag: id,
    url: '/w/' + id + '/tasks/today/' + id,
    receipt,
  };
  const calls: string[] = [];
  let failDisplay = true;
  let status = 503;
  const scope: PushScope = {
    location: { origin: 'https://notes.example' },
    registration: {
      async showNotification() {
        calls.push('display');
        if (failDisplay) throw new Error('Display permission is unavailable.');
      },
    },
    navigator: {},
    async receiptTransport(request) {
      assert.ok(request instanceof Request);
      assert.equal(
        request.url,
        'https://notes.example/api/notification-receipt',
      );
      assert.equal(request.credentials, 'omit');
      assert.deepEqual(await request.json(), { receipt });
      calls.push('receipt');
      const response = new Response(null, { status });
      status = 204;
      return response;
    },
  };
  await assert.rejects(showPushMessage(message, scope, images));
  assert.deepEqual(calls, ['display']);
  failDisplay = false;
  await showPushMessage(message, scope, images);
  assert.deepEqual(calls, ['display', 'display', 'receipt', 'receipt']);
});

await test('a resend after a worker restart repeats the lost receipt and displays silently with the same tag', async () => {
  const id = '67bdf601-59f8-46ea-baaf-4aba4c9298aa';
  const receipt = id + '.' + 'A'.repeat(43);
  const images = { icon: '/icon.png', badge: '/badge.png' };
  const message = {
    title: 'Reminder',
    body: 'Due today',
    tag: 'A'.repeat(32),
    url: '/w/' + id + '/tasks/today/' + id,
    receipt,
  };
  const db = new IDBFactory();
  const displays: NotificationOptions[] = [];
  let receiptAttempts = 0;
  let offline = true;
  const scope: PushScope = {
    location: { origin: 'https://notes.example' },
    navigator: {},
    registration: {
      async showNotification(_title, options) {
        displays.push(options);
      },
    },
    async receiptTransport(request) {
      assert.ok(request instanceof Request);
      assert.deepEqual(await request.json(), { receipt });
      receiptAttempts += 1;
      return new Response(null, { status: offline ? 503 : 204 });
    },
  };
  await showPushMessage(message, scope, images, createReminderDisplays(db));
  assert.equal(displays.length, 1);
  assert.equal(displays[0]?.silent, undefined);
  assert.equal(receiptAttempts, 3);

  offline = false;
  const restarted = createReminderDisplays(db);
  await showPushMessage(message, scope, images, restarted);
  assert.equal(displays.length, 2);
  assert.equal(displays[1]?.tag, displays[0]?.tag);
  const repeated = displays[1];
  assert.ok(repeated && 'renotify' in repeated);
  assert.equal(repeated.renotify, false);
  assert.equal(displays[1]?.silent, true);
  assert.equal(receiptAttempts, 4);
  await showPushMessage(
    { ...message, tag: 'B'.repeat(32) },
    scope,
    images,
    restarted,
  );
  assert.equal(displays.length, 3);
  assert.equal(displays[2]?.silent, undefined);
});

await test('a failed display leaves the next worker free to alert', async () => {
  const id = '67bdf601-59f8-46ea-baaf-4aba4c9298aa';
  const payload = {
    title: 'Reminder',
    body: 'Due today',
    tag: 'A'.repeat(32),
    url: '/w/' + id + '/tasks/today/' + id,
    receipt: id + '.' + 'A'.repeat(43),
  };
  const images = { icon: '/icon.png', badge: '/badge.png' };
  const db = new IDBFactory();
  const displays: NotificationOptions[] = [];
  const scope: PushScope = {
    location: { origin: 'https://notes.example' },
    navigator: {},
    receiptTransport: async () => new Response(null, { status: 204 }),
    registration: {
      async showNotification(_title, options) {
        displays.push(options);
        if (displays.length === 1) throw new Error('The first worker stopped.');
      },
    },
  };
  await assert.rejects(
    showPushMessage(payload, scope, images, createReminderDisplays(db)),
  );
  await showPushMessage(payload, scope, images, createReminderDisplays(db));
  assert.equal(displays[1]?.tag, payload.tag);
  assert.equal(displays[1]?.silent, undefined);

  await showPushMessage(
    payload,
    {
      ...scope,
      registration: {
        ...scope.registration,
        getNotifications: async () => [{}],
      },
    },
    images,
    createReminderDisplays(new IDBFactory()),
  );
  assert.equal(displays[2]?.tag, payload.tag);
  assert.equal(displays[2]?.silent, true);
});

await test('a throttled receipt honors Retry-After and stays within the push budget', async () => {
  const id = '67bdf601-59f8-46ea-baaf-4aba4c9298aa';
  const payload = {
    title: 'Reminder',
    body: 'Due today',
    tag: 'A'.repeat(32),
    url: '/w/' + id + '/tasks/today/' + id,
    receipt: id + '.' + 'A'.repeat(43),
  };
  const images = { icon: '/icon.png', badge: '/badge.png' };
  const sent: number[] = [];
  const scope: PushScope = {
    location: { origin: 'https://notes.example' },
    navigator: {},
    registration: { showNotification: async () => undefined },
    receiptTransport: async () => {
      sent.push(Date.now());
      return sent.length === 1
        ? new Response(null, { status: 429, headers: { 'retry-after': '1' } })
        : new Response(null, { status: 429, headers: { 'retry-after': '60' } });
    },
  };
  await showPushMessage(payload, scope, images);
  assert.equal(sent.length, 2);
  assert.ok((sent[1] ?? 0) - (sent[0] ?? 0) >= 1000);
});
