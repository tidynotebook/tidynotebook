import assert from 'node:assert/strict';
import test from 'node:test';
import { Writable } from 'node:stream';
import Fastify from 'fastify';
import { attachLogContext } from '../log-context.ts';
import { attachRequestLogging } from '../request-log.ts';
import {
  answerOAuthFailure,
  oauthProblemCode,
  recordOAuthRefusal,
} from './oauth-refusal.ts';

await test('only a standard OAuth code of a refused answer reaches the log', () => {
  const codeOf = (status: number, body: unknown) =>
    oauthProblemCode({ status, body });
  assert.equal(codeOf(400, { error: 'invalid_grant' }), 'invalid_grant');
  assert.equal(codeOf(401, { error: 'invalid_client' }), 'invalid_client');
  assert.equal(codeOf(400, { error: 'person_name' }), 'oauth_error_other');
  assert.equal(codeOf(400, { error: 'consent_required' }), 'oauth_error_other');
  assert.equal(codeOf(400, { error: { text: 'x' } }), 'oauth_error_other');
  assert.equal(codeOf(200, { error: 'invalid_grant' }), undefined);
  assert.equal(codeOf(400, { message: 'invalid_grant' }), undefined);
  assert.equal(codeOf(500, undefined), undefined);
});

await test('the record of an OAuth refusal has its code and nothing else of the answer', async () => {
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
  const refusal = {
    error: 'invalid_client',
    error_description: 'secret-client at https://person.example',
  };
  app.get('/refused', async (request, reply) => {
    recordOAuthRefusal(request, { status: 400, body: refusal });
    return reply.status(400).send(JSON.stringify(refusal));
  });
  app.get('/failed', { errorHandler: answerOAuthFailure }, () => {
    throw new Error('secret-client');
  });
  const answers: string[] = [];
  try {
    for (const url of ['/refused', '/failed'])
      answers.push((await app.inject({ url })).body);
  } finally {
    await app.close();
  }
  assert.deepEqual(answers, [
    JSON.stringify(refusal),
    '{"error":"server_error"}',
  ]);
  const records = lines
    .flatMap((line) => line.split('\n'))
    .filter((line) => line.includes('http.request.completed'));
  assert.deepEqual(
    records.map((line) => /"problemCode":"([^"]*)"/.exec(line)?.[1]),
    ['invalid_client', 'server_error'],
  );
  assert.equal(/secret-client|person\.example/.test(records.join('')), false);
});
