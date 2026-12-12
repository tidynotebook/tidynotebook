import assert from 'node:assert/strict';
import { createServer, request as localRequest } from 'node:http';
import { json } from 'node:stream/consumers';
import test from 'node:test';
import {
  notificationService,
  type NotificationMessage,
} from '@tidynotebook/core';
import { createServiceAdapter, serviceSettings } from './service.ts';
import { channelResponse, type ChannelTransport } from './transport.ts';

const origin = 'https://notes.example';
const task = '/w/space/tasks/upcoming/task';
const message: NotificationMessage = {
  title:
    'Review the conservation grant before the neighborhood committee meeting',
  body: 'Due tomorrow',
  tag: 'fixture',
  priority: 4,
  url: task,
};

await test('Bark and Gotify send the task link and credentials to a local receiver', async (t) => {
  const received: { body: unknown; token: string | undefined }[] = [];
  const fixture = createServer((request, response) => {
    void json(request)
      .then((body: unknown) => {
        const token = request.headers['x-gotify-key'];
        received.push({
          body,
          token: typeof token === 'string' ? token : undefined,
        });
        response.writeHead(200).end();
      })
      .catch(() => response.writeHead(400).end());
  });
  t.after(() => fixture.close());
  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  const address = fixture.address();
  assert.ok(address && typeof address === 'object');
  const destinations: string[] = [];
  const transport: ChannelTransport = async (request, signal) => {
    destinations.push(request.url);
    assert.equal(request.allowPrivateHost, true);
    return new Promise((resolve, reject) => {
      const outgoing = localRequest(
        {
          host: '127.0.0.1',
          port: address.port,
          method: 'POST',
          headers: request.headers,
          signal,
        },
        (response) => {
          response.resume();
          resolve(channelResponse(response.statusCode ?? 500, undefined));
        },
      );
      outgoing.on('error', reject);
      outgoing.end(request.body);
    });
  };
  const bark = notificationService('bark');
  const gotify = notificationService('gotify');
  assert.ok(bark && gotify);
  const signal = AbortSignal.timeout(3000);
  const barkAdapter = createServiceAdapter(bark, origin, transport);
  for (const priority of [1, 2, 3, 4] as const) {
    const config = barkAdapter.validate({
      deviceKey: 'example-bark-device-key',
    });
    assert.equal(
      (await barkAdapter.send({ ...message, priority }, config, signal)).kind,
      'accepted',
    );
    assert.deepEqual(received.at(-1), {
      token: undefined,
      body: {
        device_key: 'example-bark-device-key',
        title: message.title,
        body: message.body,
        level: 'timeSensitive',
        url: origin + task,
      },
    });
  }
  assert.deepEqual(
    destinations,
    Array.from({ length: 4 }, () => 'https://api.day.app/push'),
  );
  const customBark = barkAdapter.validate({
    server: 'https://bark.example/garden',
    deviceKey: 'example-bark-device-key',
  });
  assert.equal(
    (await barkAdapter.send(message, customBark, signal)).kind,
    'accepted',
  );
  assert.equal(destinations.at(-1), 'https://bark.example/garden/push');
  const gotifyAdapter = createServiceAdapter(gotify, origin, transport);
  const config = gotifyAdapter.validate({
    server: 'https://push.example/volunteers/',
    applicationToken: 'example-gotify-application-token',
  });
  assert.equal(
    (await gotifyAdapter.send(message, config, signal)).kind,
    'accepted',
  );
  assert.equal(destinations.at(-1), 'https://push.example/volunteers/message');
  assert.deepEqual(received.at(-1), {
    token: 'example-gotify-application-token',
    body: {
      title: message.title,
      message: message.body,
      priority: 8,
      extras: { 'client::notification': { click: { url: origin + task } } },
    },
  });
});

await test('edits keep credentials for the same destination and require a new key when it changes', () => {
  const bark = notificationService('bark');
  const ntfy = notificationService('ntfy');
  assert.ok(bark && ntfy);
  const savedBark = serviceSettings(bark, { deviceKey: 'example-key' });
  assert.deepEqual(
    serviceSettings(bark, { server: 'https://api.day.app/' }, savedBark),
    savedBark,
  );
  assert.throws(
    () => serviceSettings(bark, { server: 'https://bark.example' }, savedBark),
    { message: 'Enter a valid device key.' },
  );
  assert.deepEqual(
    serviceSettings(
      bark,
      {
        server: 'https://bark.example/reminders/',
        deviceKey: 'new-example-key',
      },
      savedBark,
    ),
    {
      public: { server: 'https://bark.example/reminders' },
      secret: { deviceKey: 'new-example-key' },
    },
  );
  const savedNtfy = {
    public: { server: 'https://ntfy.example', topic: 'garden-reminders' },
    secret: { accessToken: 'example-old-token' },
  };
  assert.deepEqual(serviceSettings(ntfy, {}, savedNtfy), savedNtfy);
  assert.equal(
    serviceSettings(ntfy, { server: 'https://ntfy2.example' }, savedNtfy)
      .secret['accessToken'],
    null,
  );
  assert.equal(
    serviceSettings(ntfy, { accessToken: null }, savedNtfy).secret[
      'accessToken'
    ],
    null,
  );
  assert.throws(
    () => serviceSettings(ntfy, { unknown: 'value' }, savedNtfy),
    /unknown field/,
  );
  for (const server of [
    'http://bark.example',
    'https://user:secret@bark.example',
    'https://bark.example/?key=secret',
  ])
    assert.throws(() => serviceSettings(bark, { server }, savedBark), {
      message:
        'Enter an HTTPS address without sign-in details, a query or a fragment.',
    });
});

await test('server address validation applies the length limit after URL normalization', () => {
  const gotify = notificationService('gotify');
  assert.ok(gotify);
  const settings = (server: string) =>
    serviceSettings(gotify, {
      server,
      applicationToken: 'example-application-token',
    });
  assert.equal(
    settings('https://gotify.example/café').public['server'],
    'https://gotify.example/caf%C3%A9',
  );
  assert.throws(
    () => settings('https://gotify.example/' + 'é'.repeat(400)),
    /Enter an HTTPS address/,
  );
});
