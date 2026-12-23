import assert from 'node:assert/strict';
import { once } from 'node:events';
import process from 'node:process';
import test from 'node:test';
import type { Worker } from 'node:worker_threads';
import Fastify from 'fastify';
import { createServerLogger } from '../logging.ts';
import { runNoteParser } from './note-parser.ts';

await test('the parser worker starts when the server listens and ends when it closes', async () => {
  const started: Worker[] = [];
  const add = (worker: Worker): void => {
    started.push(worker);
  };
  process.on('worker', add);
  const app = Fastify();
  try {
    runNoteParser(app, createServerLogger(app.log));
    await app.ready();
    await new Promise(setImmediate);
    assert.equal(started.length, 0);
    await app.listen({ host: '127.0.0.1', port: 0 });
    await new Promise(setImmediate);
    const [worker] = started;
    assert.ok(worker);
    const ended = once(worker, 'exit', { signal: AbortSignal.timeout(5000) });
    await app.close();
    await ended;
    assert.equal(started.length, 1);
  } finally {
    process.off('worker', add);
    await app.close();
  }
});
