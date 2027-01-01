import assert from 'node:assert/strict';
import test from 'node:test';
import { createTransport } from 'nodemailer';
import { loadServerConfig } from '../config.ts';
import { envelopeOf, smtpOptions, type MailMessage } from '@tidynotebook/mail';
import {
  budgetedTransport,
  mailFailureReason,
  MailQuotaError,
  MailUnavailableError,
  noMailer,
  type Mailer,
} from './mail.ts';

const message: MailMessage = {
  to: 'a@example.com',
  subject: 'Subject',
  text: 'Text\n',
  html: '<p>Text</p>',
};

await test('every message states that a program wrote it', () => {
  assert.deepEqual(
    envelopeOf('Tidy Notebook <no-reply@example.com>', message),
    {
      from: { name: 'Tidy Notebook', address: 'no-reply@example.com' },
      to: 'a@example.com',
      subject: 'Subject',
      text: 'Text\n',
      html: '<p>Text</p>',
      headers: {
        'Auto-Submitted': 'auto-generated',
        'X-Auto-Response-Suppress': 'All',
      },
    },
  );
});

await test('a display-name sender keeps its name and mailbox through the mail library', async () => {
  const transport = createTransport({ jsonTransport: true });
  const sent = await transport.sendMail({
    ...envelopeOf('"Name" <a@b>', message),
  });
  assert.deepEqual(sent.envelope, { from: 'a@b', to: ['a@example.com'] });
  const delivered: unknown = JSON.parse(String(sent.message));
  assert.ok(delivered !== null && typeof delivered === 'object');
  assert.deepEqual(Object.getOwnPropertyDescriptor(delivered, 'from')?.value, {
    address: 'a@b',
    name: 'Name',
  });
});

await test('each sign in the name of a sender stays, and the address is the same', async () => {
  const transport = createTransport({ jsonTransport: true });
  const address = 'no-reply@example.com';
  for (const [sender, name] of [
    [`Notes @ Home <${address}>`, 'Notes @ Home'],
    [`notes@example.org <${address}>`, 'notes@example.org'],
    [`"Team, Notes" <${address}>`, 'Team, Notes'],
    [`Team, Notes <${address}>`, 'Team, Notes'],
    [`Notes (Team) <${address}>`, 'Notes (Team)'],
    [`Notes: Home <${address}>`, 'Notes: Home'],
    [`Bjørn's नोट्स <${address}>`, "Bjørn's नोट्स"],
    [`"The \\"best\\" notes" <${address}>`, 'The "best" notes'],
    [`<${address}>`, ''],
    [address, ''],
  ] as const) {
    const sent = await transport.sendMail({ ...envelopeOf(sender, message) });
    assert.deepEqual(
      sent.envelope,
      { from: address, to: ['a@example.com'] },
      sender,
    );
    const delivered: unknown = JSON.parse(String(sent.message));
    assert.ok(delivered !== null && typeof delivered === 'object');
    assert.deepEqual(
      Object.getOwnPropertyDescriptor(delivered, 'from')?.value,
      { address, name },
      sender,
    );
  }
});

await test('the former product name in a sender uses the current display name', () => {
  assert.deepEqual(
    envelopeOf('tidy notebook <no-reply@example.com>', message).from,
    { name: 'Tidy Notebook', address: 'no-reply@example.com' },
  );
});

await test('a budgeted transport sends while the address has budget', async () => {
  const sent: MailMessage[] = [];
  const sendInner = (next: MailMessage): Promise<void> => {
    sent.push(next);
    return Promise.resolve();
  };
  const inner: Mailer = {
    available: () => Promise.resolve(true),
    current: () => Promise.resolve({ send: sendInner }),
    send: sendInner,
  };
  const asked: string[] = [];
  let left = 2;
  let dropped = 0;
  const transport = budgetedTransport(
    inner,
    {
      take: (address) => {
        asked.push(address);
        left -= 1;
        return Promise.resolve(
          left < 0
            ? null
            : { giveBack: () => assert.fail('every message went') },
        );
      },
    },
    () => {
      dropped += 1;
    },
  );
  assert.equal(await transport.available(), true);
  for (let attempt = 0; attempt < 3; attempt += 1)
    await transport.send(message);
  // The third message is over the budget, and it goes nowhere in silence.
  assert.equal(sent.length, 2);
  assert.equal(dropped, 1);
  assert.deepEqual(asked, ['a@example.com', 'a@example.com', 'a@example.com']);
  // The transport of one operation keeps the budget too.
  const taken = await transport.current();
  await taken?.send(message);
  assert.equal(sent.length, 2);
  assert.equal(dropped, 2);
  const none = budgetedTransport(noMailer, {
    take: () => Promise.resolve({ giveBack: () => Promise.resolve() }),
  });
  assert.equal(await none.current(), null);
  assert.equal(await none.available(), false);
  await assert.rejects(none.send(message), MailUnavailableError);
});

await test('a refused message does not use the budget of its address', async () => {
  const refused = new Error('refused');
  const send = (): Promise<void> => Promise.reject(refused);
  let left = 3;
  const transport = budgetedTransport(
    {
      available: () => Promise.resolve(true),
      current: () => Promise.resolve({ send }),
      send,
    },
    {
      take: () => {
        left -= 1;
        if (left < 0) return Promise.resolve(null);
        return Promise.resolve({
          giveBack: () => {
            left += 1;
            return Promise.reject(new Error('database'));
          },
        });
      },
    },
    () => assert.fail('a refusal became a silence'),
  );
  // More tries than the budget holds, and each one still tells the failure.
  for (let attempt = 0; attempt < 5; attempt += 1)
    await assert.rejects(transport.send(message), refused);
  assert.equal(left, 3);
});

await test('the priority of a message reaches the transport', async () => {
  const priorities: unknown[] = [];
  const send = (_message: MailMessage, priority?: string): Promise<void> => {
    priorities.push(priority);
    return Promise.resolve();
  };
  const transport = budgetedTransport(
    {
      available: () => Promise.resolve(true),
      current: () => Promise.resolve({ send }),
      send,
    },
    {
      take: () => Promise.resolve({ giveBack: () => Promise.resolve() }),
    },
  );
  await transport.send(message);
  await (await transport.current())?.send(message, 'recovery');
  assert.deepEqual(priorities, [undefined, 'recovery']);
});

await test('each security mode of the settings reaches the transport', () => {
  const mail = {
    host: 'smtp.example.com',
    port: 587,
    security: 'starttls' as const,
    username: 'notes',
    password: 'secret',
    sender: 'a@example.com',
  };
  assert.deepEqual(smtpOptions(mail), {
    host: 'smtp.example.com',
    port: 587,
    secure: false,
    requireTLS: true,
    ignoreTLS: false,
    auth: { user: 'notes', pass: 'secret' },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
  const tls = smtpOptions({ ...mail, security: 'tls', port: 465 });
  assert.equal(tls.secure, true);
  assert.equal(tls.requireTLS, false);
  const plain = smtpOptions({
    ...mail,
    security: 'none',
    username: null,
    password: null,
    host: '[2001:db8::1]',
  });
  assert.equal(plain.ignoreTLS, true);
  assert.equal(plain.auth, undefined);
  assert.equal(plain.host, '2001:db8::1');
});

await test('a failure names only its kind', () => {
  assert.equal(mailFailureReason(new MailUnavailableError()), 'unavailable');
  assert.equal(mailFailureReason({ code: 'EAUTH' }), 'authentication');
  assert.equal(mailFailureReason({ responseCode: 535 }), 'authentication');
  assert.equal(mailFailureReason({ code: 'ETLS' }), 'security');
  assert.equal(
    mailFailureReason({ code: 'ESOCKET', message: 'wrong version number' }),
    'security',
  );
  assert.equal(
    mailFailureReason({ code: 'ESOCKET', message: 'reset' }),
    'connection',
  );
  assert.equal(mailFailureReason({ code: 'ECONNECTION' }), 'connection');
  assert.equal(mailFailureReason({ code: 'EENVELOPE' }), 'sender');
  assert.equal(mailFailureReason(new Error('x')), 'other');
  // The library throws an Error, whose message is not enumerable.
  const certificate = Object.assign(new Error('certificate has expired'), {
    code: 'ESOCKET',
  });
  assert.equal(mailFailureReason(certificate), 'security');
  assert.equal(mailFailureReason('x'), 'other');
});

await test('a sending limit is its own kind of failure', () => {
  for (const text of [
    'Message failed: 550 You have exceeded your daily email sending quota.',
    'Message failed: 451 You have exceeded your monthly email sending quota.',
    'Too many requests. Please limit the number of requests per second.',
    '450 daily_quota_exceeded',
    '450 rate_limit_exceeded',
    '421 4.7.0 Rate limit exceeded',
  ])
    assert.equal(
      mailFailureReason(
        Object.assign(new Error(text), { code: 'EMESSAGE', responseCode: 550 }),
      ),
      'quota',
      text,
    );
  // The full mailbox of a recipient is no limit of this sender.
  for (const text of [
    '552 5.2.2 Quota exceeded',
    '452 4.2.2 The mailbox is over quota. Limit exceeded',
  ])
    assert.notEqual(mailFailureReason(new Error(text)), 'quota', text);
  assert.equal(mailFailureReason(new MailQuotaError()), 'quota');
});

await test('the mail fields of the environment build the transport of its URL', () => {
  // `smtps://me%40example.com:p%40ss%3Aw%2Frd%3F%23%25@smtp.example.com:465`
  // names this server. The fields name it with no percent encoding and reach
  // the transport with the same host, port, protection and sign-in.
  const config = loadServerConfig({
    TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
    TIDYNOTEBOOK_DATABASE_URL:
      'postgres://notesapp:notesapp@127.0.0.1:5432/notesapp',
    TIDYNOTEBOOK_AUTH_DATABASE_URL:
      'postgres://notesapp_auth:notesapp_auth@127.0.0.1:5432/notesapp',
    TIDYNOTEBOOK_STORAGE_ROOT: '/var/lib/notesapp',
    TIDYNOTEBOOK_AUTH_SECRET: 'test-secret-value-for-integration-checks',
    TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
    TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
    TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
    TIDYNOTEBOOK_SMTP_HOST: 'smtp.example.com',
    TIDYNOTEBOOK_SMTP_PORT: '465',
    TIDYNOTEBOOK_SMTP_SECURITY: 'tls',
    TIDYNOTEBOOK_SMTP_USERNAME: 'me@example.com',
    TIDYNOTEBOOK_SMTP_PASSWORD: 'p@ss:w/rd?#%',
    TIDYNOTEBOOK_MAIL_FROM: 'me@example.com',
  });
  assert.equal(config.mail?.kind, 'fields');
  if (config.mail?.kind !== 'fields') return;
  const options = smtpOptions(config.mail.fields);
  assert.equal(options.host, 'smtp.example.com');
  assert.equal(options.port, 465);
  assert.equal(options.secure, true);
  assert.deepEqual(options.auth, {
    user: 'me@example.com',
    pass: 'p@ss:w/rd?#%',
  });
});

await test('the wire message has text first and HTML second, with automatic headers', async () => {
  const transport = createTransport({
    streamTransport: true,
    buffer: true,
    newline: 'unix',
  });
  const sent = await transport.sendMail(
    envelopeOf('sender@example.test', message),
  );
  assert.ok(Buffer.isBuffer(sent.message));
  const wire = sent.message.toString('utf8');
  assert.match(wire, /Content-Type: multipart\/alternative;/);
  assert.match(wire, /Auto-Submitted: auto-generated/);
  assert.ok(
    wire.indexOf('Content-Type: text/plain') <
      wire.indexOf('Content-Type: text/html'),
  );
  assert.match(wire, /<p>Text<\/p>/);
});

await test('every email type reaches the wire with both alternatives', async () => {
  const { emailExamples } = await import('./fixtures/email-examples.ts');
  const transport = createTransport({ streamTransport: true, buffer: true });
  for (const { name, message: example } of emailExamples) {
    const sent = await transport.sendMail(
      envelopeOf('sender@example.test', example),
    );
    assert.ok(Buffer.isBuffer(sent.message));
    const wire = sent.message.toString('utf8');
    assert.match(wire, /Content-Type: multipart\/alternative;/, name);
    const plain = wire.indexOf('Content-Type: text/plain');
    const html = wire.indexOf('Content-Type: text/html');
    assert.ok(plain >= 0 && html > plain, name);
    assert.match(wire, /Auto-Submitted: auto-generated/, name);
    assert.match(wire, /Content-Type: multipart\/related;/, name);
    for (const appearance of ['light', 'dark']) {
      assert.ok(
        wire.includes(`Content-ID: <notebook-${appearance}@tidynotebook>`),
        name,
      );
      assert.ok(
        wire.includes(
          `Content-Disposition: inline; filename=notebook-${appearance}.png`,
        ),
        name,
      );
    }
    assert.equal(
      (wire.match(/Content-Type: image\/png/g) ?? []).length,
      2,
      name,
    );
  }
});
