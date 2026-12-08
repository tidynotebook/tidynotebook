import assert from 'node:assert/strict';
import test from 'node:test';
import { quietSmtpUrl } from '../auth/mail.ts';
import {
  InviteMailError,
  inviteMessage,
  readInviteArguments,
} from './invite-account.ts';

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

await test('an unknown option or a flag value stops the command', () => {
  for (const argv of [
    ['--email', 'person@notes.invalid', '--print-link=true'],
    ['--email', 'person@notes.invalid', '--print-links'],
    ['--email', 'person@notes.invalid', '--printlink'],
    ['--email', 'person@notes.invalid', 'extra'],
    ['--email', 'person@notes.invalid', '--email', 'other@notes.invalid'],
    ['--email', '--print-link'],
  ])
    assert.throws(
      () => readInviteArguments(argv),
      /Tidy Notebook/,
      argv.join(' '),
    );
  assert.throws(
    () =>
      readInviteArguments(['--email=a@notes.invalid', '--token=secret-value']),
    (error: unknown) =>
      error instanceof Error &&
      error.message.includes('--token') &&
      !error.message.includes('secret-value'),
  );
});

await test('an invitation URL loses the logging options of the transport library', () => {
  const url = new URL(
    quietSmtpUrl(
      'smtps://user:p%40ss@mail.notes.invalid:465/?logger=true&debug=true&transactionLog=true&pool=true',
    ),
  );
  assert.equal(url.searchParams.has('logger'), false);
  assert.equal(url.searchParams.has('debug'), false);
  assert.equal(url.searchParams.has('transactionLog'), false);
  assert.equal(url.searchParams.get('pool'), 'true');
  assert.equal(url.password, 'p%40ss');
});

await test('a failed invitation mail names its kind and never the server reply', () => {
  const error = new InviteMailError('sender');
  assert.equal(
    error.message,
    'Tidy Notebook: the invitation exists, but its mail failed (sender). Check the mail settings.',
  );
});
