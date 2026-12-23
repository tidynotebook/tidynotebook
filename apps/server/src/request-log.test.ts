import assert from 'node:assert/strict';
import test from 'node:test';
import { Writable } from 'node:stream';
import Fastify from 'fastify';
import { attachLogContext, requestChildLogger } from './log-context.ts';
import {
  attachRequestLogging,
  problemInstance,
  redactPath,
  redactUrl,
} from './request-log.ts';

await test('redactUrl removes a password reset token from the path', () => {
  const token = 'live-reset-token';

  assert.equal(
    redactUrl(`/api/auth/reset-password/${token}`),
    '/api/auth/reset-password/[redacted]',
  );
  assert.equal(
    redactUrl(`/api/auth/reset-password/${token}?callbackURL=/notes`),
    '/api/auth/reset-password/[redacted]?[redacted]',
  );
});

await test('redactUrl keeps a path that has no secret segment', () => {
  assert.equal(
    redactUrl('/api/auth/reset-password'),
    '/api/auth/reset-password',
  );
  assert.equal(redactUrl('/api/health'), '/api/health');
  assert.equal(
    redactUrl('/api/workspaces/123/search?q=private'),
    '/api/workspaces/123/search?[redacted]',
  );
});

/**
 * The reader path of a published link, which defect D42 named.
 *
 * The token is in a path segment, the reading ticket is in the query, and
 * `/published/` is the whole reader boundary. One rule therefore matches one
 * shape, and no part of a reader address reaches a log line.
 */
await test('redactUrl removes the whole reader path of a published link', () => {
  const token = 'live-published-token';
  const ticket = 'live-reading-ticket';
  assert.equal(redactUrl(`/published/${token}`), '/published/[redacted]');
  assert.equal(
    redactUrl(`/published/${token}?ticket=${ticket}`),
    '/published/[redacted]?[redacted]',
  );
  // The note and the revision of a picture are identifiers, and no log line
  // needs one, so the whole subpath goes with the token.
  const address = `/published/${token}/attachments/note-id/revision-id`;
  assert.equal(redactUrl(address), '/published/[redacted]');
  for (const line of [redactUrl(address), redactPath(address)]) {
    assert.ok(!line.includes(token));
    assert.ok(!line.includes('note-id'));
    assert.ok(!line.includes('revision-id'));
  }
});

await test('redactPath keeps an address that names no secret', () => {
  assert.equal(redactPath('/api/workspaces'), '/api/workspaces');
  // A path that only starts with the word is not the reader boundary.
  assert.equal(redactPath('/publishedxyz'), '/publishedxyz');
});

/**
 * The address inside a problem body, which defect D46 named.
 *
 * The body declares `instance` as a URI reference, so the marker of a log
 * record cannot travel into one. A secret address keeps its prefix only.
 */
await test('a problem body repeats no secret and no marker', () => {
  const token = 'live-published-token';
  assert.equal(
    problemInstance(`/published/${token}/attachments/a/b?ticket=t`),
    '/published/',
  );
  assert.equal(
    problemInstance(`/api/auth/reset-password/${token}`),
    '/api/auth/reset-password/',
  );
  // The marker of a log record is not a URI reference, so it is not here.
  assert.ok(!problemInstance(`/published/${token}`).includes('['));
  assert.equal(
    problemInstance('/api/workspaces/123/search?q=private'),
    '/api/workspaces/123/search',
  );
});

await test('a refused request records its problem code and no other text', async () => {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(chunk.toString('utf8'));
      callback();
    },
  });
  const app = Fastify({ logger: { level: 'info', stream } });
  attachLogContext(app);
  attachRequestLogging(app);
  const answers: Record<string, { status: number; body: object }> = {
    consent: {
      status: 403,
      body: { code: 'consent_required', detail: 'person@example.com' },
    },
    oauth: { status: 400, body: { error: 'person_name' } },
    words: { status: 400, body: { code: 'Person Name' } },
    fine: { status: 200, body: { code: 'note_text' } },
  };
  app.get<{ Params: { name: string } }>('/:name', async (request, reply) => {
    const answer = answers[request.params.name];
    return reply.status(answer?.status ?? 500).send(answer?.body);
  });
  try {
    for (const name of Object.keys(answers)) await app.inject(`/${name}`);
  } finally {
    await app.close();
  }
  const records = lines
    .flatMap((line) => line.split('\n'))
    .filter((line) => line.includes('http.request.completed'));
  assert.deepEqual(
    records.map((line) => /"problemCode":"([^"]*)"/.exec(line)?.[1]),
    ['consent_required', undefined, undefined, undefined],
  );
  assert.equal(
    /example\.com|Person Name|person_name/.test(records.join('')),
    false,
  );
});

await test('a request record names the route template and a safe request id', async () => {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(chunk.toString('utf8'));
      callback();
    },
  });
  const app = Fastify({
    logger: { level: 'info', stream },
    genReqId: (request) => {
      const supplied = request.headers['x-request-id'];
      return typeof supplied === 'string' ? supplied : 'generated';
    },
    childLoggerFactory: requestChildLogger,
  });
  attachLogContext(app);
  attachRequestLogging(app);
  app.get('/api/workspaces/:workspaceId/notes/:path', async (request) => {
    request.log.warn({ event: 'route.note' }, 'route note');
    return {};
  });
  const uuid = '123e4567-e89b-12d3-a456-426614174000';
  try {
    await app.inject({
      url: '/api/workspaces/ws-1/notes/person%40example.com%20my%20diary',
      headers: { 'x-request-id': 'my.secret.diary' },
    });
    await app.inject({
      url: '/no/route/person%40example.com',
      headers: { 'x-request-id': uuid },
    });
  } finally {
    await app.close();
  }
  const routeRecord = lines.find((line) => line.includes('route.note')) ?? '';
  assert.equal(routeRecord.includes('my.secret'), false, routeRecord);
  assert.match(routeRecord, /"reqId":"[0-9a-f-]{36}"/);
  const records = lines
    .flatMap((line) => line.split('\n'))
    .filter((line) => line.includes('http.request.completed'))
    .map((line): unknown => JSON.parse(line));
  const all = JSON.stringify(records);
  for (const secret of ['example.com', 'diary', 'my.secret'])
    assert.equal(all.includes(secret), false, `logged: ${secret}`);
  assert.match(all, /"url":"\/api\/workspaces\/:workspaceId\/notes\/:path"/);
  assert.match(all, /"url":"unmatched"/);
  assert.equal(all.includes(uuid), true);
  const routeId = /"reqId":"([0-9a-f-]{36})"/.exec(routeRecord)?.[1] ?? '';
  assert.equal(all.includes(routeId), true, 'one id for each request');
});
