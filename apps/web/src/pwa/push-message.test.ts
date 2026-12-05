import assert from 'node:assert/strict';
import test from 'node:test';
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
    async fetch(input, init) {
      assert.equal(input, '/api/notification-receipt');
      assert.equal(init.credentials, 'omit');
      assert.equal(init.body, JSON.stringify({ receipt }));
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
