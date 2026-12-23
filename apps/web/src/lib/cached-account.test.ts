import assert from 'node:assert/strict';
import test from 'node:test';
import { readCachedAccount } from './cached-account.ts';

await test('an offline account keeps its last saved task sort choices', () => {
  const accountId = 'account';
  const listSorts = { inbox: 'title-asc', today: 'priority-desc' };
  const cached = readCachedAccount(
    JSON.stringify({
      accountId,
      preferences: { appearance: 'system', tasks: { listSorts } },
    }),
  );

  assert.equal(cached?.accountId, accountId);
  assert.deepEqual(cached?.preferences.tasks?.listSorts, listSorts);
});

await test('an offline start opens the notes of an account that needed consent', () => {
  const cached = readCachedAccount(
    JSON.stringify({
      accountId: 'account',
      preferences: { appearance: 'system' },
      consentRequired: true,
    }),
  );
  assert.equal(cached?.consentRequired, false);
});
