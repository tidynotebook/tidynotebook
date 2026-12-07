import assert from 'node:assert/strict';
import test from 'node:test';
import { remindersCanReach } from './channel-attention.ts';

await test('reminders reach the account only through a working channel that is on', () => {
  assert.equal(remindersCanReach([]), false);
  assert.equal(
    remindersCanReach([{ enabled: false, disabledReason: null }]),
    false,
  );
  assert.equal(
    remindersCanReach([
      { enabled: true, disabledReason: 'The service refused the token.' },
    ]),
    false,
  );
  assert.equal(
    remindersCanReach([
      { enabled: false, disabledReason: null },
      { enabled: true, disabledReason: null },
    ]),
    true,
  );
});
