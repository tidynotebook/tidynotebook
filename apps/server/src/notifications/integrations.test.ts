import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { text } from 'node:stream/consumers';
import test, { type TestContext } from 'node:test';
import {
  notificationService,
  type NotificationMessage,
  type SendResult,
} from '@tidynotebook/core';
import { createServiceAdapter, serviceSettings } from './service.ts';
import { channelReply, type ChannelRequest } from './transport.ts';

const origin = 'https://notes.example';
const message: NotificationMessage = {
  title:
    '/start@garden_bot 🌱 @everyone <!here> <@123> _review_ **notes** `code` [text](https://example.test/supplies) & café (/help) gardener@example.test',
  body: 'Due tomorrow',
  url: '/w/garden/tasks/upcoming/check-seeds',
  tag: 'task-occurrence',
  priority: 1,
  timestamp: Date.UTC(2026, 11, 6, 9),
};
const link = origin + message.url;
const discordUrl =
  'https://discord.com/api/webhooks/123456789/fictional-discord-token';
const slackUrl =
  'https://hooks.slack.com/services/TEXAMPLE/BEXAMPLE/fictional-slack-token';
const teamsUrl =
  'https://default0000.aa.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/20/workflows/12345678/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sig=fictional-teams-token';
const webhookUrl =
  'https://fixture.example/incoming?key=fictional-webhook-token';
const key = Buffer.alloc(32, 42);
const signingSecret = 'whsec_' + key.toString('base64');

type Reply = readonly [
  status: number,
  body: string,
  headers?: Readonly<Record<string, string>>,
];

async function receiver(t: TestContext) {
  let reply: Reply = [200, 'ok'];
  const requests: {
    readonly outbound: ChannelRequest;
    readonly raw: string;
  }[] = [];
  let outbound: ChannelRequest | undefined;
  const server = createServer((incoming, response) => {
    void text(incoming)
      .then((raw) => {
        assert.ok(outbound);
        requests.push({ outbound, raw });
        const [status, body, headers] = reply;
        response.writeHead(status, headers).end(body);
      })
      .catch(() => response.writeHead(500).end());
  });
  t.after(() => server.close());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  function service(
    kind: string,
    input: Record<string, string>,
    notification = message,
  ) {
    const entry = notificationService(kind);
    assert.ok(entry);
    const adapter = createServiceAdapter(entry, origin, (outgoing, signal) => {
      outbound = outgoing;
      return new Promise((resolve, reject) => {
        const post = request(
          {
            host: '127.0.0.1',
            port,
            method: 'POST',
            headers: outgoing.headers,
            signal,
          },
          (response) =>
            void channelReply(response, outgoing.response).then(
              resolve,
              reject,
            ),
        );
        post.on('error', reject);
        post.end(outgoing.body);
      });
    });
    const config = adapter.validate(input);
    return {
      config,
      send(answer: Reply, deliveryId?: string) {
        reply = answer;
        return adapter.send(
          notification,
          config,
          AbortSignal.timeout(3_000),
          deliveryId,
        );
      },
    };
  }
  function last() {
    const sent = requests.at(-1);
    assert.ok(sent);
    const body: unknown = JSON.parse(sent.raw);
    return { ...sent, body };
  }
  return { service, last };
}

await test('Pushover, Telegram, Discord, Slack and Teams send literal text and classify provider replies', async (t) => {
  const local = await receiver(t);
  async function replies(
    service: ReturnType<typeof local.service>,
    cases: readonly (readonly [Reply, SendResult['kind'], number?])[],
  ) {
    for (const [answer, kind, seconds] of cases) {
      const result = await service.send(answer);
      assert.equal(result.kind, kind, answer[1]);
      if (seconds !== undefined)
        assert.deepEqual(result, { kind: 'retry', afterSeconds: seconds });
      assert.ok(!JSON.stringify(result).includes('fictional-'));
    }
  }

  await t.test('Pushover', async () => {
    const userKey = 'u'.repeat(30);
    const applicationToken = 't'.repeat(30);
    const provider = local.service(
      'pushover',
      { userKey, applicationToken },
      { ...message, priority: 4 },
    );
    await replies(provider, [
      [[400, '{"status":0,"token":"fictional-wrong-token"}'], 'refused'],
      [[429, '{"status":0}', { 'Retry-After': '40' }], 'retry', 40],
      [
        [429, '{"status":0}', { 'X-Limit-App-Reset': '4102444800' }],
        'retry',
        43_201,
      ],
      [[200, '{"status":0}'], 'refused'],
      [[503, ''], 'retry'],
      [[200, '{"status":1}'], 'accepted'],
    ]);
    assert.equal(
      local.last().outbound.url,
      'https://api.pushover.net/1/messages.json',
    );
    assert.deepEqual(local.last().body, {
      user: userKey,
      token: applicationToken,
      title: message.title,
      message: message.body,
      priority: 0,
      url: link,
      url_title: 'Open task',
    });
  });

  await t.test('Telegram', async () => {
    const provider = local.service('telegram', {
      botToken: '4123456789:fictional-telegram-token',
      chatId: '-1001234567890',
    });
    await replies(provider, [
      [[404, '{"ok":false,"error_code":404}'], 'refused'],
      [[200, '{"ok":false,"error_code":400}'], 'refused'],
      [
        [429, '{"ok":false,"error_code":429,"parameters":{"retry_after":23}}'],
        'retry',
        23,
      ],
      [
        [200, '{"ok":false,"error_code":429,"parameters":{"retry_after":19}}'],
        'retry',
        19,
      ],
      [[200, '{"ok":true}'], 'accepted'],
    ]);
    assert.equal(
      local.last().outbound.url,
      'https://api.telegram.org/bot4123456789:fictional-telegram-token/sendMessage',
    );
    assert.deepEqual(local.last().body, {
      chat_id: -1001234567890,
      text: '/\u200bstart@garden_bot 🌱 @\u200beveryone <!here> <@\u200b123> _review_ **notes** `code` [text](https://example.test/supplies) & café (/\u200bhelp) gardener@example.test\nDue tomorrow',
      link_preview_options: { is_disabled: true },
      reply_markup: { inline_keyboard: [[{ text: 'Open task', url: link }]] },
    });
  });

  await t.test('Discord', async () => {
    const provider = local.service('discord', { webhookUrl: discordUrl });
    await replies(provider, [
      [[404, '{"code":10015}'], 'gone'],
      [[401, '{"code":50027,"message":"fictional-token"}'], 'refused'],
      [[429, '{"retry_after":1.23}'], 'retry', 2],
      [[429, '', { 'Retry-After': '2.5' }], 'retry', 3],
      [[200, '{"id":"123"}'], 'accepted'],
    ]);
    assert.equal(local.last().outbound.url, discordUrl + '?wait=true');
    assert.deepEqual(local.last().body, {
      allowed_mentions: { parse: [] },
      embeds: [
        {
          author: { name: message.title },
          description: message.body,
          title: 'Open task',
          url: link,
        },
      ],
    });
  });

  await t.test('Slack', async () => {
    const provider = local.service('slack', { webhookUrl: slackUrl });
    await replies(provider, [
      [[404, 'no_service'], 'gone'],
      [[200, 'channel_is_archived'], 'gone'],
      [[200, 'invalid_token'], 'refused'],
      [[429, 'rate_limited', { 'Retry-After': '27' }], 'retry', 27],
      [[200, 'x'.repeat(17_000)], 'refused'],
      [[200, 'ok'], 'accepted'],
    ]);
    assert.equal(local.last().outbound.url, slackUrl);
    const escaped =
      '/start@garden_bot 🌱 @everyone &lt;!here&gt; &lt;@123&gt; _review_ **notes** `code` [text](https://example.test/supplies) &amp; café (/help) gardener@example.test\nDue tomorrow';
    assert.deepEqual(local.last().body, {
      text: escaped,
      parse: 'none',
      mrkdwn: false,
      unfurl_links: false,
      unfurl_media: false,
      blocks: [
        {
          type: 'section',
          text: { type: 'plain_text', text: escaped, emoji: false },
          accessory: {
            type: 'button',
            action_id: 'open_task',
            text: { type: 'plain_text', text: 'Open task', emoji: false },
            url: link,
          },
        },
      ],
    });
  });

  await t.test('Teams Workflows', async () => {
    const provider = local.service('teams', { webhookUrl: teamsUrl });
    await replies(provider, [
      [[404, '{"error":{"code":"WorkflowNotFound"}}'], 'gone'],
      [[401, '{"error":{"code":"AuthenticationFailed"}}'], 'refused'],
      [[429, '', { 'Retry-After': '18' }], 'retry', 18],
      [[200, 'Microsoft Teams endpoint returned HTTP error 429'], 'retry'],
      [[200, '{"error":{"code":"BadRequest"}}'], 'refused'],
      [[202, ''], 'accepted'],
    ]);
    assert.equal(local.last().outbound.url, new URL(teamsUrl).href);
    assert.deepEqual(local.last().body, {
      type: 'message',
      attachments: [
        {
          contentType: 'application/vnd.microsoft.card.adaptive',
          contentUrl: null,
          content: {
            type: 'AdaptiveCard',
            version: '1.2',
            body: [message.title, message.body].map((value) => ({
              type: 'RichTextBlock',
              inlines: [{ type: 'TextRun', text: value }],
            })),
            actions: [
              { type: 'Action.OpenUrl', title: 'Open task', url: link },
            ],
          },
        },
      ],
    });
  });
});

await test('Standard Webhooks signs the exact request bytes and keeps its ID across retries', async (t) => {
  const local = await receiver(t);
  const provider = local.service('webhook', { webhookUrl, signingSecret });
  let now = Date.UTC(2026, 11, 6, 9);
  t.mock.method(Date, 'now', () => now);
  const deliveryId = 'fixture_schedule_3_channel';
  const verifier = await crypto.subtle.importKey(
    'raw',
    new Uint8Array(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  for (const [reply, result] of [
    [[429, '', { 'Retry-After': '50' }], { kind: 'retry', afterSeconds: 50 }],
    [[204, ''], { kind: 'accepted' }],
    [[410, ''], { kind: 'gone', reason: 'This channel no longer exists.' }],
  ] as const) {
    assert.deepEqual(await provider.send(reply, deliveryId), result);
    const { outbound, raw, body } = local.last();
    assert.equal(outbound.allowPrivateHost, true);
    assert.equal(outbound.url, webhookUrl);
    assert.deepEqual(body, {
      type: 'task.reminder',
      timestamp: new Date(message.timestamp ?? 0).toISOString(),
      data: {
        title: message.title,
        body: message.body,
        url: link,
        priority: 1,
      },
    });
    const attemptTime = String(now / 1000);
    assert.equal(outbound.headers['webhook-id'], deliveryId);
    assert.equal(outbound.headers['webhook-timestamp'], attemptTime);
    const signature = outbound.headers['webhook-signature'];
    assert.ok(typeof signature === 'string' && signature.startsWith('v1,'));
    assert.equal(
      await crypto.subtle.verify(
        'HMAC',
        verifier,
        new Uint8Array(Buffer.from(signature.slice(3), 'base64')),
        new TextEncoder().encode(deliveryId + '.' + attemptTime + '.' + raw),
      ),
      true,
    );
    assert.ok(!JSON.stringify(outbound).includes(signingSecret));
    now += 60_000;
  }
});

await test('webhook addresses are credentials and vendor fields accept only their own destinations', async (t) => {
  const local = await receiver(t);
  for (const [kind, url] of [
    ['discord', discordUrl],
    ['slack', slackUrl],
    ['teams', teamsUrl],
    ['webhook', webhookUrl],
  ] as const) {
    const options = kind === 'webhook' ? { signingSecret } : {};
    const provider = local.service(kind, { webhookUrl: url, ...options });
    assert.deepEqual(provider.config.public, {});
    assert.deepEqual(provider.config.secret, {
      webhookUrl: new URL(url).href,
      ...options,
    });
    assert.throws(
      () => local.service(kind, { webhookUrl: url + '#fragment', ...options }),
      /HTTPS/,
    );
    if (kind !== 'webhook')
      assert.throws(
        () =>
          local.service(kind, {
            webhookUrl: url.replace('https://', 'https://example.test/'),
          }),
        /HTTPS/,
      );
  }
});

await test('an unsigned webhook sends the stable ID without a signature', async (t) => {
  const local = await receiver(t);
  const provider = local.service('webhook', { webhookUrl });
  assert.deepEqual(await provider.send([204, ''], 'fixture_delivery'), {
    kind: 'accepted',
  });
  const { outbound, body } = local.last();
  assert.deepEqual(outbound.headers, {
    'Content-Type': 'application/json',
    'webhook-id': 'fixture_delivery',
  });
  assert.deepEqual(body, {
    type: 'task.reminder',
    timestamp: new Date(message.timestamp ?? 0).toISOString(),
    data: { title: message.title, body: message.body, url: link, priority: 1 },
  });
  const service = notificationService('webhook');
  assert.ok(service);
  const saved = serviceSettings(service, { webhookUrl, signingSecret });
  assert.deepEqual(serviceSettings(service, {}, saved), saved);
  assert.deepEqual(
    serviceSettings(service, { signingSecret: null }, saved),
    provider.config,
  );
});
