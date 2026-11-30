import assert from 'node:assert/strict';
import test from 'node:test';
import { showPushMessage, type PushScope } from './push-message.ts';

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
  const message = {
    title: 'Review the agenda',
    body: 'Due tomorrow, 10:00',
    tag: id,
    url: '/w/' + id + '/tasks/upcoming/' + id,
  };
  await showPushMessage({ ...message, badge: 3 }, scope);
  assert.deepEqual(notifications, [
    {
      title: message.title,
      options: { body: message.body, tag: id, data: message.url },
    },
  ]);
  await showPushMessage({ ...message, badge: 0 }, scope);
  await showPushMessage({ ...message, badge: -1 }, scope);
  await showPushMessage({ ...message, url: 'https://other.example/' }, scope);
  assert.deepEqual(counts, [3, 0]);
  assert.equal(notifications.length, 3);
  await showPushMessage({ ...message, badge: 5 }, { ...scope, navigator: {} });
  assert.equal(notifications.length, 4);
});
