import assert from 'node:assert/strict';
import test from 'node:test';
import {
  importPartBytes,
  maxArchiveBytes,
  maxImportParts,
} from '@tidynotebook/core';
import { AttemptCounters } from '../../plugins/attempt-store.ts';
import { AttemptsExceededError } from '../../plugins/problem.ts';
import {
  accountEndSends,
  accountPartSends,
  countImportSend,
  importPartSends,
} from './sends.ts';

await test('an import can send each of its parts again, and more', () => {
  assert.equal(importPartSends(1), 40);
  assert.equal(importPartSends(importPartBytes + 1), 44);
  assert.equal(maxImportParts, 82);
  assert.equal(importPartSends(maxArchiveBytes), 364);
  // Two of the largest imports with each send still fit in one hour.
  assert.ok(accountPartSends > 2 * importPartSends(maxArchiveBytes));
});

await test('each import of an hour can end after every try of the page', () => {
  const startsInOneHour = 120;
  assert.ok(accountEndSends > startsInOneHour * 4);
});

await test('a send past the limit states the time to wait', async () => {
  const attempts = new AttemptCounters();
  const headers = new Map<string, unknown>();
  const reply = {
    header: (name: string, value: string) => headers.set(name, value),
  };
  const send = (key: string) => countImportSend(attempts, reply, key, 2);
  await send('me:import');
  await send('me:import');
  assert.equal(headers.size, 0);
  await assert.rejects(send('me:import'), AttemptsExceededError);
  const wait = Number(headers.get('retry-after'));
  assert.ok(wait > 3_590 && wait <= 3_600);
  await send('me:next-import');
});
