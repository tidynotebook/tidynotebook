import assert from 'node:assert/strict';
import test from 'node:test';
import { notificationService } from '@notesapp/core';
import { createServiceAdapter } from './service.ts';
import type { ChannelRequest } from './transport.ts';

const ntfy = notificationService('ntfy');
assert.ok(ntfy);

await test('ntfy publishes UTF-8 JSON at the HTTPS root with the task link and mapped priority', async () => {
  const requests: ChannelRequest[] = [];
  const adapter = createServiceAdapter(
    ntfy,
    'https://notes.example',
    async (request) => {
      requests.push(request);
      return { kind: 'accepted' };
    },
  );
  const publicConfig = { server: 'https://ntfy.example', topic: 'tasks_team' };
  for (const priority of [1, 2, 3, 4] as const) {
    const token = priority === 1 ? 'example-token' : null;
    const config = adapter.validate({ ...publicConfig, accessToken: token });
    const result = await adapter.send(
      {
        title: 'Réunion',
        body: 'Due tomorrow, 14:00',
        url: '/w/space/tasks/upcoming/task',
        priority,
        tag: 'test',
      },
      config,
      AbortSignal.timeout(1500),
    );
    assert.equal(result.kind, 'accepted');
    const request = requests.at(-1);
    assert.ok(request);
    assert.equal(request.url, 'https://ntfy.example/');
    assert.equal(request.kind, 'ntfy');
    assert.equal(request.allowPrivateHost, true);
    assert.equal(
      request.headers['Authorization'],
      token ? 'Bearer example-token' : undefined,
    );
    assert.equal(request.headers['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(request.body.toString()), {
      topic: 'tasks_team',
      title: 'Réunion',
      message: 'Due tomorrow, 14:00',
      priority: [5, 4, 3, 3][priority - 1],
      click: 'https://notes.example/w/space/tasks/upcoming/task',
    });
  }
});
await test('ntfy validates the saved destination and credentials before each send', async () => {
  const adapter = createServiceAdapter(ntfy, 'https://notes.example', () => {
    throw new Error('An invalid message reached the transport.');
  });
  const valid = { server: 'https://ntfy.example', topic: 'reminders' };
  const message = {
    title: 'Reminder',
    body: 'Due today',
    url: '/',
    priority: 3,
    tag: '1',
  } as const;
  assert.doesNotThrow(() =>
    adapter.validate({ ...valid, topic: 'a'.repeat(64) }),
  );
  for (const publicConfig of [
    { ...valid, topic: 'a'.repeat(65) },
    { ...valid, topic: 'bad/topic' },
    { ...valid, server: 'http://ntfy.example' },
    { ...valid, server: 'https://ntfy.example/path' },
  ]) {
    assert.throws(() => adapter.validate(publicConfig));
    assert.equal(
      (
        await adapter.send(
          message,
          { public: publicConfig, secret: {} },
          AbortSignal.timeout(1500),
        )
      ).kind,
      'refused',
    );
  }
  assert.throws(() => adapter.validate({ ...valid, accessToken: 'bad token' }));
  const saved = adapter.validate(valid);
  assert.equal(
    (
      await adapter.send(
        { ...message, url: 'https://elsewhere.example/' },
        saved,
        AbortSignal.timeout(1500),
      )
    ).kind,
    'refused',
  );
});
