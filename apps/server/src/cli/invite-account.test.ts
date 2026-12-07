import assert from 'node:assert/strict';
import test from 'node:test';
import { inviteMessage, readInviteArguments } from './invite-account.ts';

await test('the link flag is off unless the operator passes it', () => {
  assert.deepEqual(readInviteArguments(['--email', 'person@notes.invalid']), {
    email: 'person@notes.invalid',
    printLink: false,
  });
  assert.deepEqual(
    readInviteArguments(['--email=person@notes.invalid', '--print-link']),
    { email: 'person@notes.invalid', printLink: true },
  );
  assert.throws(() => readInviteArguments(['--print-link']), /--email/);
});

await test('the output holds the link only when the invitation is not mailed', () => {
  const expiresAt = '2026-12-09T10:00:00.000Z';
  const mailed = inviteMessage({
    email: 'person@notes.invalid',
    link: null,
    expiresAt,
  });
  assert.match(mailed, /mailed an invitation to person@notes\.invalid/);
  assert.doesNotMatch(mailed, /https?:/);
  const printed = inviteMessage({
    email: 'person@notes.invalid',
    link: 'https://notes.invalid/invitation#secret',
    expiresAt,
  });
  assert.equal(
    printed.trimEnd().split('\n').at(-1),
    'https://notes.invalid/invitation#secret',
  );
});
