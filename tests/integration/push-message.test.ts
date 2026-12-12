/**
 * A reminder push from the server job to the service worker and back.
 *
 * The real notification job of the server claims a due reminder, signs its
 * receipt and hands the message to a recording web push channel, as the push
 * service would. The worker code of the web app shows that message and posts
 * its receipt to the real receipt route, and the delivery records it.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import type { ChannelAdapter } from '@tidynotebook/core';
import { createApp, loadServerConfig } from '@tidynotebook/server';
import { openNotificationWork } from '@tidynotebook/storage-server';
import { createNotificationChannelSeal } from '../../apps/server/dist/auth/seal.js';
import { createNotificationJobs } from '../../apps/server/dist/jobs/notifications.js';
import { createNotificationReceipts } from '../../apps/server/dist/notifications/receipts.js';
import {
  openNotification,
  showPushMessage,
  type PushScope,
} from '../../apps/web/src/pwa/push-message.ts';
import { createReminderDisplays } from '../../apps/web/src/pwa/reminder-displays.ts';
import {
  createDisposableDatabase,
  openSession,
  seedWorkspace,
} from './support/database.ts';

const secret = 'push-message-test-secret-0123456789';
const database = await createDisposableDatabase();
const directory = await mkdtemp(join(tmpdir(), 'tidynotebook-push-test-'));
// The app has no push keys, so its own notification job claims no web push
// delivery, and the job of this test sends each one.
const app = await createApp(
  loadServerConfig({
    TIDYNOTEBOOK_ORIGIN: 'https://notes.example',
    TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
    TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
    TIDYNOTEBOOK_STORAGE_ROOT: directory,
    TIDYNOTEBOOK_AUTH_SECRET: secret,
    TIDYNOTEBOOK_LOG_LEVEL: 'silent',
    TIDYNOTEBOOK_MAX_BODY_BYTES: '8388608',
    TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
    TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
  }),
);
const sql = await openSession(database.migrationUrl);
const work = openNotificationWork(database.runtimeUrl, ['webpush']);
const seal = createNotificationChannelSeal(secret);
const owner = randomUUID();
const space = randomUUID();
await seedWorkspace(database, space, [{ accountId: owner, role: 'owner' }]);
await sql.query(
  `insert into account_preferences(account_id,time_zone) values($1,'UTC')
  on conflict(account_id) do update set time_zone='UTC'`,
  [owner],
);
await sql.query(
  `insert into notification_channels(account_id,id,kind,name,public_config,sealed_config)
  values($1,gen_random_uuid(),'webpush','Device','{}',$2)`,
  [owner, seal.seal('{}')],
);

type Pushed = Readonly<Record<string, unknown>>;

/** The messages that the push service took, as the worker receives them. */
const pushed: Pushed[] = [];
const pushService: ChannelAdapter<AbortSignal> = {
  kind: 'webpush',
  capabilities: { badge: true, replaceByTag: true, priority: false },
  validate: () => ({ public: {}, secret: {} }),
  async send(message) {
    const received: Pushed = { ...message };
    pushed.push(structuredClone(received));
    return { kind: 'accepted', statusCode: 201 };
  },
};
const jobs = createNotificationJobs(
  work,
  [pushService],
  seal,
  createNotificationReceipts(secret).issue,
);

/** Queues one due reminder, sends it, and answers the pushed message. */
async function push(): Promise<Pushed> {
  const task = randomUUID();
  await sql.query(
    `insert into tasks(workspace_id,id,title,occurrence_id,position,assignee_id,created_by,
    revision,field_revisions,due_date,due_time)
    values($1,$2,'Review the agenda',gen_random_uuid(),'a',$3,$3,1,'{}',
      (now() at time zone 'UTC')::date,to_char(now() at time zone 'UTC','HH24:MI'))`,
    [space, task, owner],
  );
  await sql.query(
    `insert into task_reminders(workspace_id,task_id,id,kind)
    values($1,$2,gen_random_uuid(),'automatic')`,
    [space, task],
  );
  await sql.query(
    `insert into task_events(workspace_id,task_id,revision,account_id,command,changed_fields)
    values($1,$2,1,$3,'create','["due"]')`,
    [space, task, owner],
  );
  assert.equal(await work.planDueSchedules(), 1);
  const before = pushed.length;
  assert.equal(await jobs.send(), true);
  assert.equal(pushed.length, before + 1);
  const message = pushed.at(-1);
  assert.ok(message);
  return message;
}

/** The delivery of a receipt, as the receipt route recorded it. */
async function received(receipt: unknown): Promise<boolean> {
  assert.equal(typeof receipt, 'string');
  const [row] = await sql.query<{ received: boolean }>(
    `select received_at is not null as received from notification_deliveries
    where receipt_id=$1`,
    [String(receipt).split('.')[0]],
  );
  assert.ok(row);
  return row.received;
}

/** Posts a receipt of the worker to the receipt route of the app. */
async function receiptRoute(
  request: Parameters<typeof fetch>[0],
): Promise<Response> {
  assert.ok(request instanceof Request);
  assert.equal(request.url, 'https://notes.example/api/notification-receipt');
  assert.equal(request.credentials, 'omit');
  const answer = await app.inject({
    method: 'POST',
    url: '/api/notification-receipt',
    headers: {
      host: new URL(request.url).host,
      'content-type': request.headers.get('content-type') ?? '',
    },
    payload: await request.text(),
  });
  return new Response(null, { status: answer.statusCode });
}

const images = { icon: '/icon.png', badge: '/badge.png' };

/** The `renotify` option, which the DOM types of TypeScript do not name. */
function renotifyOf(options: NotificationOptions | undefined): unknown {
  return options !== undefined && 'renotify' in options
    ? options.renotify
    : undefined;
}

function scopeOf(
  overrides: Partial<PushScope> = {},
): PushScope & { readonly shown: NotificationOptions[] } {
  const shown: NotificationOptions[] = [];
  return {
    location: { origin: 'https://notes.example' },
    navigator: {},
    registration: {
      async showNotification(_title, options) {
        shown.push(options);
      },
    },
    receiptTransport: receiptRoute,
    ...overrides,
    shown,
  };
}

try {
  await test('a reminder push shows its task, reports its receipt and sets the device badge', async () => {
    const message = await push();
    assert.equal(typeof message['receipt'], 'string');
    assert.equal(await received(message['receipt']), false);
    const titles: string[] = [];
    const counts: number[] = [];
    const scope = scopeOf({
      registration: {
        async showNotification(title, options) {
          titles.push(title);
          scope.shown.push(options);
        },
      },
      navigator: {
        async setAppBadge(count) {
          counts.push(count);
        },
        async clearAppBadge() {
          counts.push(0);
        },
      },
    });
    await showPushMessage({ ...message, badge: 3 }, scope, images);
    assert.deepEqual(titles, ['Review the agenda']);
    const [shown] = scope.shown;
    assert.equal(shown?.tag, message['tag']);
    assert.equal(shown?.data, message['url']);
    assert.match(String(shown?.data), /^\/w\/[^/]+\/tasks\//);
    assert.equal(shown?.body, message['body']);
    assert.equal(shown?.requireInteraction, true);
    assert.equal(renotifyOf(shown), false);
    assert.equal(shown?.icon, images.icon);
    assert.equal(shown?.badge, images.badge);
    assert.equal(await received(message['receipt']), true);

    // A zero badge clears the count, and a negative one changes nothing.
    await showPushMessage({ ...message, badge: 0 }, scope, images);
    await showPushMessage({ ...message, badge: -1 }, scope, images);
    assert.deepEqual(counts, [3, 0]);
    // A device with no badge support still shows the reminder.
    await showPushMessage({ ...message, badge: 5 }, scopeOf(), images);
    // A message with only its text and address, as an older server sends it,
    // shows with no timestamp and posts no receipt.
    const plain = scopeOf({
      receiptTransport: () => assert.fail('A receipt was posted.'),
    });
    await showPushMessage(
      Object.fromEntries(
        Object.entries(message).filter(
          ([key]) => !['receipt', 'badge', 'timestamp'].includes(key),
        ),
      ),
      plain,
      images,
    );
    assert.equal(plain.shown.length, 1);
    assert.ok(!('timestamp' in (plain.shown[0] ?? {})));
    assert.equal(plain.shown[0]?.tag, message['tag']);
    // An address on another origin opens the app root with a plain reminder.
    await showPushMessage(
      { ...message, url: 'https://other.example/' },
      scope,
      images,
    );
    assert.equal(titles.at(-1), 'Reminder');
    assert.deepEqual(scope.shown.at(-1), {
      ...images,
      body: 'Open Tidy Notebook to check your tasks.',
      data: '/',
      requireInteraction: true,
    });
  });

  await test('the worker reports a receipt only after display and retries a temporary failure', async () => {
    const message = await push();
    let failDisplay = true;
    const calls: string[] = [];
    const scope = scopeOf({
      registration: {
        async showNotification() {
          calls.push('display');
          if (failDisplay)
            throw new Error('Display permission is unavailable.');
        },
      },
      async receiptTransport(request) {
        calls.push('receipt');
        // The first receipt meets a temporary failure before the route.
        return calls.filter((call) => call === 'receipt').length === 1
          ? new Response(null, { status: 503 })
          : receiptRoute(request);
      },
    });
    await assert.rejects(showPushMessage(message, scope, images));
    assert.deepEqual(calls, ['display']);
    assert.equal(await received(message['receipt']), false);
    failDisplay = false;
    await showPushMessage(message, scope, images);
    assert.deepEqual(calls, ['display', 'display', 'receipt', 'receipt']);
    assert.equal(await received(message['receipt']), true);
  });

  await test('a resend after a worker restart repeats the lost receipt and shows silently with the same tag', async () => {
    const message = await push();
    const db = new IDBFactory();
    let offline = true;
    let attempts = 0;
    const scope = scopeOf({
      async receiptTransport(request) {
        attempts += 1;
        return offline
          ? new Response(null, { status: 503 })
          : receiptRoute(request);
      },
    });
    await showPushMessage(message, scope, images, createReminderDisplays(db));
    assert.equal(scope.shown.length, 1);
    assert.equal(scope.shown[0]?.silent, undefined);
    assert.equal(attempts, 3);
    assert.equal(await received(message['receipt']), false);

    // The server sends the same delivery again when its receipt is late.
    await sql.query(
      `update notification_deliveries set receipt_retry_at=now()
      where receipt_id=$1`,
      [String(message['receipt']).split('.')[0]],
    );
    assert.equal(await jobs.send(), true);
    const resent = pushed.at(-1);
    assert.ok(resent);
    assert.equal(resent['tag'], message['tag']);
    assert.equal(resent['receipt'], message['receipt']);

    offline = false;
    const restarted = createReminderDisplays(db);
    await showPushMessage(resent, scope, images, restarted);
    assert.equal(scope.shown.length, 2);
    assert.equal(scope.shown[1]?.tag, scope.shown[0]?.tag);
    assert.equal(renotifyOf(scope.shown[1]), false);
    assert.equal(scope.shown[1]?.silent, true);
    assert.equal(attempts, 4);
    assert.equal(await received(message['receipt']), true);

    // Another reminder still alerts.
    const next = await push();
    await showPushMessage(next, scope, images, restarted);
    assert.equal(scope.shown.length, 3);
    assert.equal(scope.shown[2]?.silent, undefined);
  });

  await test('a failed display leaves the next worker free to alert', async () => {
    const message = await push();
    const db = new IDBFactory();
    let shown = 0;
    const scope = scopeOf({
      registration: {
        async showNotification(_title, options) {
          shown += 1;
          scope.shown.push(options);
          if (shown === 1) throw new Error('The first worker stopped.');
        },
      },
    });
    await assert.rejects(
      showPushMessage(message, scope, images, createReminderDisplays(db)),
    );
    await showPushMessage(message, scope, images, createReminderDisplays(db));
    assert.equal(scope.shown[1]?.tag, message['tag']);
    assert.equal(scope.shown[1]?.silent, undefined);
    // A notification that is still open with the tag makes a repeat silent.
    await showPushMessage(
      message,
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
    assert.equal(scope.shown[2]?.tag, message['tag']);
    assert.equal(scope.shown[2]?.silent, true);
    assert.equal(await received(message['receipt']), true);
  });

  await test('a throttled receipt honors Retry-After and stays within the push budget', async () => {
    const message = await push();
    const sent: number[] = [];
    await showPushMessage(
      message,
      scopeOf({
        async receiptTransport() {
          sent.push(Date.now());
          return new Response(null, {
            status: 429,
            headers: { 'retry-after': sent.length === 1 ? '1' : '60' },
          });
        },
      }),
      images,
    );
    assert.equal(sent.length, 2);
    assert.ok((sent[1] ?? 0) - (sent[0] ?? 0) >= 1000);
  });

  await test('a notification click reuses an app window and opens one when none exists', async () => {
    const message = await push();
    const url = new URL(String(message['url']), 'https://notes.example').href;
    const calls: string[] = [];
    let windows = [
      {
        url,
        focus: async () => {
          calls.push('focus');
        },
        navigate: async (address: string) => {
          calls.push(address);
        },
      },
    ];
    const clients = {
      matchAll: async (options: unknown) => {
        assert.deepEqual(options, {
          type: 'window',
          includeUncontrolled: true,
        });
        return windows;
      },
      openWindow: async (address: string) => {
        calls.push(`open ${address}`);
      },
    };
    await openNotification(url, clients);
    windows = [];
    await openNotification(url, clients);
    assert.deepEqual(calls, ['focus', url, `open ${url}`]);
  });
} finally {
  await app.close();
  await work.close();
  await sql.close();
  await database.destroy();
  await rm(directory, { recursive: true, force: true });
}
