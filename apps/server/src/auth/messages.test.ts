import assert from 'node:assert/strict';
import test from 'node:test';
import {
  invitationMessage,
  lifetimeWords,
  passwordChangedMessage,
  passwordResetMessage,
  removalNoticeMessage,
  signUpAttemptMessage,
  verificationMessage,
} from './messages.ts';

const removalAt = '2026-10-30T23:30:00-02:00';
const origin = 'https://notes.example.com';
const link = 'https://notes.example.com/page#secret-token';

const messages = [
  invitationMessage({ to: 'a@example.com', origin, link, lifetimeHours: 168 }),
  verificationMessage({ to: 'a@example.com', origin, link, lifetimeHours: 24 }),
  signUpAttemptMessage({ to: 'a@example.com', origin }),
  passwordResetMessage({ to: 'a@example.com', origin, link, lifetimeHours: 1 }),
  passwordChangedMessage({
    to: 'a@example.com',
    origin,
    changedAt: '2026-10-23T14:05:00Z',
  }),
  removalNoticeMessage({
    to: 'a@example.com',
    origin,
    removalAt,
    days: 30,
    portal: true,
  }),
];

await test('a life in hours reads as a whole phrase with its count', () => {
  assert.equal(lifetimeWords(1), '1 hour');
  assert.equal(lifetimeWords(5), '5 hours');
  assert.equal(lifetimeWords(24), '1 day');
  assert.equal(lifetimeWords(168), '7 days');
  assert.equal(lifetimeWords(36), '36 hours');
});

await test('every message identifies the installation in text', () => {
  for (const message of messages) {
    assert.equal(message.to, 'a@example.com');
    assert.match(message.text, /Tidy Notebook at notes\.example\.com/);
    assert.match(
      message.text,
      /Sent by Tidy Notebook at notes\.example\.com\.\n$/,
    );
    // No secret of a link reaches a subject, which a mailbox list shows.
    assert.equal(message.subject.includes('secret-token'), false);
    assert.equal(/[–—]/.test(message.text), false);
  }
});

await test('a link stands alone on its line, with its life', () => {
  const [invitation, verification, , reset] = messages;
  for (const message of [invitation, verification, reset])
    assert.ok(message?.text.split('\n').includes(link));
  assert.match(invitation?.text ?? '', /expires in 7 days and works once\./);
  assert.match(verification?.text ?? '', /expires in 24 hours\./);
  assert.match(reset?.text ?? '', /expires in 1 hour and works once\./);
});

await test('a message that changes nothing says what to do next', () => {
  const [, , attempt, , changed] = messages;
  assert.ok(
    attempt?.text.split('\n').includes('https://notes.example.com/login'),
  );
  assert.match(attempt?.text ?? '', /select Forgot password/);
  assert.ok(
    changed?.text
      .split('\n')
      .includes('https://notes.example.com/forgot-password'),
  );
});

await test('the mail before a removal names the time, the way to keep the account and the export', () => {
  const thirty = removalNoticeMessage({
    to: 'a@example.com',
    origin,
    removalAt,
    days: 30,
    portal: true,
  });
  assert.equal(thirty.subject, 'Tidy Notebook account deletion on 31 October');
  assert.match(thirty.text, /Permanent deletion\n31 October 2026 \(UTC\)/);
  assert.ok(thirty.html.includes('31 October 2026 (UTC)'));
  assert.match(thirty.text, /start or renew a plan in Billing/);
  assert.ok(thirty.text.split('\n').includes(`${origin}/login`));
  assert.match(thirty.text, /sign in and select Export my notes/);
  assert.doesNotMatch(
    thirty.text,
    /Settings|Export (?:all notes|this workspace)/,
  );
  const seven = removalNoticeMessage({
    to: 'a@example.com',
    origin,
    removalAt,
    days: 7,
    portal: false,
  });
  assert.equal(
    seven.subject,
    'Final reminder before account deletion on 31 October',
  );
  assert.match(seven.text, /ask your installation administrator/);
  assert.doesNotMatch(seven.text, /billing|portal/);
  const one = removalNoticeMessage({
    to: 'a@example.com',
    origin,
    removalAt,
    days: 1,
    portal: false,
  });
  assert.equal(one.subject, seven.subject);
});

await test('every email matches its HTML and text golden files', async () => {
  const { readFile } = await import('node:fs/promises');
  const { emailExamples } = await import('./fixtures/email-examples.ts');
  for (const { name, message } of emailExamples) {
    assert.equal(
      message.html,
      await readFile(
        new URL(`./fixtures/emails/${name}.html.golden`, import.meta.url),
        'utf8',
      ),
      name,
    );
    assert.equal(
      message.text,
      await readFile(
        new URL(`./fixtures/emails/${name}.txt`, import.meta.url),
        'utf8',
      ),
      name,
    );
    assert.match(message.html, /<html lang="en"/);
    assert.equal((message.html.match(/<h1\b/g) ?? []).length, 1, name);
    assert.doesNotMatch(message.html, /<script\b|<link\b|url\(/i);
    assert.doesNotMatch(message.text, /If the button does not work/);
    assert.ok(Buffer.byteLength(message.html) < 102_000, name);
    assert.match(message.html, /src="cid:notebook-light@tidynotebook"/);
    assert.match(message.html, /src="cid:notebook-dark@tidynotebook"/);
    assert.equal(message.inlineImages?.length, 2);
    assert.deepEqual(
      [...message.html.matchAll(/src="([^"]+)"/g)].map((match) => match[1]),
      ['cid:notebook-light@tidynotebook', 'cid:notebook-dark@tidynotebook'],
    );
    const links = [...message.html.matchAll(/href="([^"]+)"/g)];
    if (name === 'test-message' || name === 'support') {
      assert.doesNotMatch(
        message.html,
        /class="button"|If the button does not work/,
      );
      assert.equal(links.length, name === 'support' ? 1 : 0);
    } else {
      assert.match(message.html, /class="button"/);
      assert.equal(links[0]?.[1], links[1]?.[1], name);
    }
    for (const [, link] of links) {
      const decoded = (link ?? '').replaceAll('&amp;', '&');
      assert.ok(
        message.text.split('\n').includes(decoded),
        `${name}: ${decoded}`,
      );
    }
  }
});

await test('an available inviter name is escaped and an empty name uses the general invitation', () => {
  const named = invitationMessage({
    to: 'a@example.test',
    origin,
    link,
    lifetimeHours: 24,
    inviterName: '<img src=x onerror=alert(1)> & Alex',
  });
  assert.doesNotMatch(named.html, /<img src=x/);
  assert.match(named.html, /&lt;img src=x onerror=alert\(1\)&gt; &amp; Alex/);
  assert.match(named.text, /<img src=x onerror=alert\(1\)> & Alex invited you/);
  const unnamed = invitationMessage({
    to: 'a@example.test',
    origin,
    link,
    lifetimeHours: 24,
    inviterName: '   ',
  });
  assert.match(
    unnamed.text,
    /An installation administrator invited you to create an account/,
  );
});

await test('billing removal mail links to support when configured', () => {
  const base = {
    to: 'a@example.test',
    origin,
    days: 7,
    removalAt,
    portal: true,
  };
  assert.doesNotMatch(removalNoticeMessage(base).html, />Get support<\/a>/);
  const supportUrl =
    'https://support.example.test/help?topic=account&from=email';
  const configured = removalNoticeMessage({ ...base, supportUrl });
  assert.match(configured.html, />Get support<\/a>/);
  assert.doesNotMatch(configured.html, />https:\/\/support/);
  assert.ok(configured.text.split('\n').includes(supportUrl));
});

await test('password change time is recorded in UTC in both message parts', () => {
  const message = passwordChangedMessage({
    to: 'a@example.test',
    origin,
    changedAt: '2026-10-24T00:05:00+10:00',
  });
  assert.match(message.text, /Changed at\n23 October 2026 at 14:05 UTC/);
  assert.ok(message.html.includes('23 October 2026 at 14:05 UTC'));
  assert.doesNotMatch(message.text, /tell your administrator/);
  assert.ok(message.html.includes('Tidy Notebook'));
  assert.doesNotMatch(message.text, /\u00a0/);
  assert.doesNotMatch(message.subject, /\u00a0/);
});
