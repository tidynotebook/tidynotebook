import assert from 'node:assert/strict';
import test from 'node:test';
import { OperationalError } from '@tidynotebook/core';
import { createLogger, createMemorySink } from '@tidynotebook/logging';
import Fastify from 'fastify';
import { ImageCheckBusyError, UnavailableNowError } from './busy.ts';
import { answerFailures } from './error-handler.ts';
import { setTelemetry, telemetry } from '../telemetry.ts';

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
    memory.records.filter(({ event }) => event === 'http.request.failed')
      .length;

  const check = await app.inject('/check');
  assert.equal(check.statusCode, 503);
  assert.ok(check.headers['retry-after']);
  assert.equal(faults(), 0);
  assert.equal((await app.inject('/space')).statusCode, 503);
  assert.equal(faults(), 1);
});

await test('a short database outage reports no fault, and a lasting one does', async (t) => {
  const memory = createMemorySink();
  const app = Fastify();
  t.after(() => app.close());
  const reported: unknown[] = [];
  setTelemetry({
    ...telemetry(),
    reportFault: (error) => {
      reported.push(error);
    },
  });
  t.after(() => {
    setTelemetry(null);
  });
  let now = 0;
  answerFailures(app, createLogger(memory.sink), () => now);
  app.get('/notes', () => {
    throw new OperationalError('unavailable', 'The database is away.');
  });
  app.get('/broken', () => {
    throw new Error('A fault of the code.');
  });

  for (; now < 180_000; now += 15_000)
    assert.equal((await app.inject('/notes')).statusCode, 503);
  assert.equal(reported.length, 0);
  assert.equal(memory.records.length, 12);

  await app.inject('/broken');
  assert.equal(reported.length, 1);
  await app.inject('/notes');
  assert.equal(reported.length, 2);
});
