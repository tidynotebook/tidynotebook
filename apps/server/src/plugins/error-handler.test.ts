import assert from 'node:assert/strict';
import test from 'node:test';
import { createLogger, createMemorySink } from '@tidynotebook/logging';
import Fastify from 'fastify';
import { ImageCheckBusyError, UnavailableNowError } from './busy.ts';
import { answerFailures } from './error-handler.ts';

await test('an image check with no time answers 503 and is no fault of the server', async (t) => {
  const memory = createMemorySink();
  const app = Fastify();
  t.after(() => app.close());
  answerFailures(app, createLogger(memory.sink));
  app.get('/check', () => {
    throw new ImageCheckBusyError('The server is busy. Try again.');
  });
  app.get('/space', () => {
    throw new UnavailableNowError('No space now.');
  });
  const faults = (): number =>
    memory.records().filter(({ event }) => event === 'http.request.failed')
      .length;

  const check = await app.inject('/check');
  assert.equal(check.statusCode, 503);
  assert.ok(check.headers['retry-after']);
  assert.equal(faults(), 0);
  assert.equal((await app.inject('/space')).statusCode, 503);
  assert.equal(faults(), 1);
});
