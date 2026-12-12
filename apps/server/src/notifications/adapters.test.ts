import assert from 'node:assert/strict';
import test from 'node:test';
import { createECDH, randomBytes } from 'node:crypto';
import { createServer, request as httpRequest } from 'node:http';
import { once } from 'node:events';
import type {
  Dispatch,
  NotificationWork,
  SendResult,
} from '@tidynotebook/core';
import { createNotificationChannelSeal } from '../auth/seal.ts';
import { createNotificationJobs } from '../jobs/notifications.ts';
import {
  channelAddressAllowed,
  channelLookup,
  channelResponse,
  createChannelTransport,
} from './transport.ts';
import { readNotificationSettings } from './settings.ts';
import { createWebPushAdapter } from './web-push.ts';

function pair() {
  const key = createECDH('prime256v1');
  key.generateKeys();
  return {
    publicKey: key.getPublicKey().toString('base64url'),
    privateKey: Buffer.from(
      key.getPrivateKey().toString('hex').padStart(64, '0'),
      'hex',
    ).toString('base64url'),
  };
}

await test('the push settings accept only a complete matching key pair and contact', () => {
  const keys = pair();
  const input = {
    TIDYNOTEBOOK_PUSH_SUBJECT: 'mailto:owner@example.com',
    TIDYNOTEBOOK_PUSH_VAPID_PUBLIC_KEY: keys.publicKey,
    TIDYNOTEBOOK_PUSH_VAPID_PRIVATE_KEY: keys.privateKey,
  };
  assert.equal(readNotificationSettings(input).ok, true);
  assert.deepEqual(readNotificationSettings({}), {
    ok: true,
    value: { vapid: null, privateHosts: [] },
  });
  for (const changes of [
    { TIDYNOTEBOOK_PUSH_VAPID_PRIVATE_KEY: '' },
    { TIDYNOTEBOOK_PUSH_VAPID_PUBLIC_KEY: pair().publicKey },
    { TIDYNOTEBOOK_PUSH_SUBJECT: 'contact' },
  ])
    assert.equal(readNotificationSettings({ ...input, ...changes }).ok, false);
});
await test('the channel transport separates public addresses from approved private hosts', async () => {
  for (const address of [
    '0.0.0.0',
    '::',
    '127.0.0.1',
    '169.254.3.4',
    '::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '192.0.2.12',
  ]) {
    assert.equal(channelAddressAllowed(address, false), false);
    assert.equal(channelAddressAllowed(address, true), false);
  }
  for (const address of ['192.168.0.1', 'fd00::1']) {
    assert.equal(channelAddressAllowed(address, false), false);
    assert.equal(channelAddressAllowed(address, true), true);
  }
  assert.equal(channelAddressAllowed('1.1.1.1', false), true);
  assert.equal(channelAddressAllowed('2606:4700:4700::1111', false), true);
  const send = createChannelTransport(['192.168.0.1']);
  for (const [kind, url, allowPrivateHost] of [
    ['webpush', 'https://192.168.0.1', true],
    ['bark', 'https://192.168.0.2', true],
    ['gotify', 'https://192.168.0.2', true],
  ] as const) {
    const result = await send(
      {
        kind,
        url,
        allowPrivateHost,
        body: Buffer.alloc(0),
        headers: {},
      },
      AbortSignal.timeout(1000),
    );
    assert.equal(result.kind, 'refused');
  }
  assert.equal(channelResponse(302, undefined).kind, 'refused');
  assert.equal(channelResponse(410, undefined).kind, 'gone');
  assert.equal(channelResponse(400, undefined).kind, 'refused');
  assert.deepEqual(channelResponse(503, undefined), { kind: 'retry' });
  assert.deepEqual(channelResponse(429, '120'), {
    kind: 'retry',
    afterSeconds: 120,
  });
});

await test('an expired request records a timeout without a provider response', async () => {
  const send = createChannelTransport([]);
  const signal = AbortSignal.abort(
    new DOMException('Test timeout', 'TimeoutError'),
  );
  assert.deepEqual(
    await send(
      {
        kind: 'webpush',
        url: 'https://push.example.com/test',
        body: Buffer.alloc(0),
        headers: {},
      },
      signal,
    ),
    { kind: 'retry', failure: 'timeout' },
  );
});

await test('an abort after the TLS gate returns the resend before the request sends', async (t) => {
  let requests = 0;
  const server = createServer((_request, reply) => {
    requests++;
    reply.writeHead(201).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const send = createChannelTransport([], (_url, options, respond) => {
    const outgoing = httpRequest(
      {
        host: '127.0.0.1',
        port: address.port,
        agent: false,
        method: options.method,
        signal: options.signal,
      },
      respond,
    );
    outgoing.on('socket', (socket) => {
      socket.on('connect', () => socket.emit('secureConnect'));
    });
    return outgoing;
  });
  const input = {
    kind: 'webpush',
    url: 'https://push.example.com/test',
    body: Buffer.from('message'),
    headers: {},
  };
  const abort = new AbortController();
  let cancelled = 0;
  assert.deepEqual(
    await send(input, abort.signal, async () => {
      assert.equal(requests, 0);
      abort.abort();
      return async () => {
        cancelled++;
      };
    }),
    { kind: 'retry', failure: 'timeout' },
  );
  assert.equal(cancelled, 1);
  assert.equal(requests, 0);

  assert.equal(
    (
      await send(input, AbortSignal.timeout(1000), async () => {
        assert.equal(requests, 0);
        return async () => {
          cancelled++;
        };
      })
    ).kind,
    'accepted',
  );
  assert.equal(requests, 1);
  assert.equal(cancelled, 1);
});
await test('the socket receives a single checked DNS answer and rejects mixed public and private answers', async () => {
  let lookups = 0;
  const answers = [
    { address: '1.1.1.1', family: 4 },
    { address: '8.8.8.8', family: 4 },
  ];
  const pin = channelLookup(false, async (host) => {
    assert.equal(host, 'push.example');
    lookups++;
    return answers;
  });
  function resolve() {
    return new Promise<unknown>((accept, reject) =>
      pin('push.example', { all: true }, (error, value) =>
        error ? reject(error) : accept(value),
      ),
    );
  }
  assert.deepEqual(await resolve(), [answers[0]]);
  assert.equal(lookups, 1);
  answers[1] = { address: '192.168.2.10', family: 4 };
  await assert.rejects(resolve());
  assert.equal(lookups, 2);
});

await test('Web Push encrypts the payload and signs the request before it reaches the pinned transport', async () => {
  const vapid = { ...pair(), subject: 'mailto:admin@example.com' };
  const browser = pair();
  const message = {
    title: 'Review the agenda',
    body: 'Due 09:00',
    url: '/',
    tag: 'test',
    priority: 4,
  } as const;
  let calls = 0;
  const adapter = createWebPushAdapter(vapid, async (req) => {
    calls++;
    assert.equal(req.kind, 'webpush');
    assert.equal(req.headers['Content-Encoding'], 'aes128gcm');
    assert.match(String(req.headers['Authorization']), /^vapid /);
    assert.equal(req.headers['TTL'], 43_200);
    assert.equal(req.headers['Urgency'], 'high');
    assert.ok(!req.body.includes(message.title));
    return { kind: 'accepted' };
  });
  const valid = adapter.validate({
    browser: 'Browser',
    endpoint: 'https://push.example.com/test',
    keys: {
      auth: randomBytes(16).toString('base64url'),
      p256dh: browser.publicKey,
    },
  });
  assert.deepEqual(
    await adapter.send(message, valid, new AbortController().signal),
    { kind: 'accepted' },
  );
  assert.equal(
    (
      await adapter.send(
        message,
        { public: {}, secret: {} },
        new AbortController().signal,
      )
    ).kind,
    'gone',
  );
  assert.equal(calls, 1);
});

await test('a receipt resend replaces a queued Web Push copy for the same occurrence', async (t) => {
  const now = Date.parse('2026-12-05T17:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const vapid = { ...pair(), subject: 'mailto:admin@example.com' };
  const seal = createNotificationChannelSeal('test only');
  const queued = new Map<string, Buffer>();
  const ttls: unknown[] = [];
  let resendStarts = 0;
  const adapter = createWebPushAdapter(
    vapid,
    async ({ headers, body }, _signal, beforeRequest) => {
      await beforeRequest?.();
      const topic = headers['Topic'];
      assert.ok(
        typeof topic === 'string' && /^[A-Za-z0-9_-]{32}$/.test(topic),
        'Each reminder push has a valid replacement topic.',
      );
      queued.set(topic, body);
      ttls.push(headers['TTL']);
      return { kind: 'accepted', statusCode: 201 };
    },
  );
  const config = adapter.validate({
    browser: 'Browser',
    endpoint: 'https://push.example.com/test',
    keys: {
      auth: randomBytes(16).toString('base64url'),
      p256dh: pair().publicKey,
    },
  });
  const first: Dispatch = {
    kind: adapter.kind,
    deliveryId: 'schedule_1_channel',
    receiptId: 'first-receipt',
    publicConfig: config.public,
    sealedConfig: seal.seal(JSON.stringify(config.secret)),
    message: {
      title: 'Reminder',
      body: 'Due 22:30',
      url: '/',
      tag: 'task',
      priority: 4,
      timestamp: now,
    },
  };
  const dispatches = [
    first,
    { ...first, receiptResend: true },
    { ...first, deliveryId: 'schedule_2_channel', receiptId: 'next-receipt' },
  ];
  const results: SendResult[] = [];
  const issuedReceipts: string[] = [];
  const store: NotificationWork = {
    computeSchedules: async () => 0,
    planDueSchedules: async () => 0,
    async claimDelivery(allowReceiptResends) {
      assert.equal(allowReceiptResends, true);
      return dispatches.length === 0 ? null : 'claim';
    },
    beginDispatch: async () => dispatches.shift() ?? null,
    async startReceiptResend() {
      resendStarts++;
      return true;
    },
    cancelReceiptResend: async () =>
      assert.fail('Unexpected resend cancellation.'),
    async recordDeliveryResult(_token, result) {
      results.push(result);
    },
  };
  const jobs = createNotificationJobs(store, [adapter], seal, (receipt) => {
    issuedReceipts.push(receipt);
    return 'test-receipt';
  });

  assert.equal(await jobs.send(), true);
  assert.equal(queued.size, 1);
  assert.equal(resendStarts, 0);

  t.mock.timers.tick(120_000);
  assert.equal(await jobs.send(), true);
  assert.equal(queued.size, 1);
  assert.equal(resendStarts, 1);
  assert.deepEqual(ttls, [43_200, 43_080]);

  assert.equal(await jobs.send(), true);
  assert.equal(queued.size, 2);
  assert.equal(resendStarts, 1);
  assert.deepEqual(issuedReceipts, [
    'first-receipt',
    'first-receipt',
    'next-receipt',
  ]);
  assert.deepEqual(results, [
    { kind: 'accepted', statusCode: 201, receiptExpected: true },
    { kind: 'accepted', statusCode: 201, receiptExpected: true },
    { kind: 'accepted', statusCode: 201, receiptExpected: true },
  ]);
});

await test('Web Push requests immediate delivery at every task priority and keeps the reminder expiry', async (t) => {
  const now = Date.parse('2026-12-02T09:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const vapid = { ...pair(), subject: 'mailto:admin@example.com' };
  const ttls: unknown[] = [];
  const adapter = createWebPushAdapter(vapid, async ({ headers }) => {
    assert.equal(headers['Urgency'], 'high');
    assert.equal(headers['Topic'], undefined);
    ttls.push(headers['TTL']);
    return { kind: 'accepted' };
  });
  const config = adapter.validate({
    browser: 'Browser',
    endpoint: 'https://push.example.com/test',
    keys: {
      auth: randomBytes(16).toString('base64url'),
      p256dh: pair().publicKey,
    },
  });
  const signal = new AbortController().signal;
  const message = {
    title: 'Review the agenda',
    body: 'Due Wed 2 Dec 2026, 09:00',
    url: '/',
    tag: 'test',
    priority: 4,
  } as const;
  const hour = 60 * 60_000;
  for (const priority of [1, 2, 3, 4] as const) {
    const result = await adapter.send(
      { ...message, priority, timestamp: now },
      config,
      signal,
    );
    assert.equal(result.kind, 'accepted');
  }
  assert.equal(
    (
      await adapter.send(
        { ...message, timestamp: now - 8 * hour },
        config,
        signal,
      )
    ).kind,
    'accepted',
  );
  assert.deepEqual(ttls, [43_200, 43_200, 43_200, 43_200, 14_400]);
  assert.equal(
    (
      await adapter.send(
        { ...message, timestamp: now - 12 * hour },
        config,
        signal,
      )
    ).kind,
    'retry',
  );
  assert.equal(ttls.length, 5);
});
