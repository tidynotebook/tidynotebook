import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { defaultAnalyticsPolicy } from '@tidynotebook/core';
import { analyticsOff } from '../analytics/config.ts';
import { pseudonymOf } from '../analytics/pseudonym.ts';
import {
  analyticsPseudonym,
  readPseudonymArguments,
} from './analytics-pseudonym.ts';

const accountId = '00000000-0000-4000-8000-000000000001';
const idKey = 'cli-test-pseudonym-key-0123456789abcdef';

await test('the command reads one account id', () => {
  assert.equal(readPseudonymArguments(['--account', accountId]), accountId);
  assert.equal(
    readPseudonymArguments([`--account=${accountId.toUpperCase()}`]),
    accountId,
  );
  for (const argv of [
    [],
    [accountId],
    ['--account'],
    ['--account', 'person@notes.invalid'],
    ['--account', accountId, 'extra'],
  ])
    assert.throws(
      () => readPseudonymArguments(argv),
      /Tidy Notebook/,
      argv.join(' '),
    );
});

await test('the pseudonym is the one that the events of the account carry', () => {
  const pseudonym = analyticsPseudonym(
    { sink: 'log', policy: defaultAnalyticsPolicy, idKey },
    accountId,
  );
  assert.equal(pseudonym, pseudonymOf(idKey, accountId));
  // The documented formula, so an operator can check it without the server.
  assert.equal(
    pseudonym,
    createHmac('sha256', idKey)
      .update(`account:${accountId}`)
      .digest('base64url'),
  );
});

await test('a server with analytics off has no pseudonym', () => {
  assert.throws(
    () => analyticsPseudonym(analyticsOff, accountId),
    /analytics is off/,
  );
});
