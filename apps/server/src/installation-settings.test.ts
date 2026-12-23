/**
 * The decider of the mail transport and of the legal documents: the environment
 * wins, the stored row applies otherwise, and the password stays sealed until a
 * message goes. A registration policy that the environment names is locked.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { StoredInstallationSettings } from '@tidynotebook/core';
import { emptyInstallationSettings } from '@tidynotebook/core';
import { loadServerConfig } from './config.ts';
import { createInstallationSettings } from './installation-settings.ts';
import { createMailPasswordSeal } from './auth/seal.ts';
import type { MailMessage } from '@tidynotebook/mail';
import { MailUnavailableError, type ApplicationMail } from './auth/mail.ts';

const secret = 'installation-settings-test-secret-0123456789';
const base = {
  TIDYNOTEBOOK_ORIGIN: 'https://notes.example.com',
  TIDYNOTEBOOK_DATABASE_URL: 'postgres://app:app@127.0.0.1:5432/notesapp',
  TIDYNOTEBOOK_AUTH_DATABASE_URL:
    'postgres://auth:auth@127.0.0.1:5432/notesapp',
  TIDYNOTEBOOK_STORAGE_ROOT: '/var/lib/notesapp',
  TIDYNOTEBOOK_AUTH_SECRET: secret,
  TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
  TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
  TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
};
const seal = createMailPasswordSeal(secret);
const message: MailMessage = {
  to: 'a@example.com',
  subject: 's',
  text: 't',
  html: '<p>t</p>',
};

/** A decider over one row, and the transports it built. */
function decider(
  row: StoredInstallationSettings,
  overrides: Readonly<Record<string, string>> = {},
  environmentMail: { send: (m: MailMessage) => Promise<void> } | null = null,
) {
  const connected: ApplicationMail[] = [];
  const sent: MailMessage[] = [];
  const settings = createInstallationSettings({
    config: loadServerConfig({ ...base, ...overrides }),
    reader: { installationSettings: () => Promise.resolve(row) },
    environmentMail,
    environmentTexts: { terms: null, privacy: null },
    passwordSeal: seal,
    connect: (mail) => {
      connected.push(mail);
      return {
        send: (next) => {
          sent.push(next);
          return Promise.resolve();
        },
      };
    },
  });
  return { settings, connected, sent };
}

const stored: StoredInstallationSettings = {
  ...emptyInstallationSettings,
  mail: {
    host: 'smtp.example.com',
    port: 587,
    security: 'starttls',
    username: 'notes',
    passwordSealed: seal.seal('mail-password'),
    sender: 'Notes <no-reply@example.com>',
  },
};

await test('no setting is no transport', async () => {
  const { settings } = decider(emptyInstallationSettings);
  assert.equal(await settings.mailer.available(), false);
  await assert.rejects(settings.mailer.send(message), MailUnavailableError);
  assert.equal((await settings.mailView()).source, 'none');
});

await test('the stored transport opens its password at the message', async () => {
  const { settings, connected, sent } = decider(stored);
  assert.equal(await settings.mailer.available(), true);
  await settings.mailer.send(message);
  assert.equal(connected.at(-1)?.password, 'mail-password');
  assert.deepEqual(sent, [message]);
  const view = await settings.mailView();
  assert.deepEqual(view, {
    source: 'application',
    host: 'smtp.example.com',
    port: 587,
    security: 'starttls',
    username: 'notes',
    sender: 'Notes <no-reply@example.com>',
    passwordStored: true,
  });
  assert.ok(!JSON.stringify(view).includes('mail-password'));
});

await test('the transport of one operation stays through a change of the row', async () => {
  let row: StoredInstallationSettings = stored;
  const sent: MailMessage[] = [];
  const settings = createInstallationSettings({
    config: loadServerConfig(base),
    reader: { installationSettings: () => Promise.resolve(row) },
    environmentMail: null,
    environmentTexts: { terms: null, privacy: null },
    passwordSeal: seal,
    connect: () => ({
      send: (next) => {
        sent.push(next);
        return Promise.resolve();
      },
    }),
  });
  const transport = await settings.mailer.current();
  assert.notEqual(transport, null);
  // Another administrator removes the mail before the message goes.
  row = emptyInstallationSettings;
  await transport?.send(message);
  assert.deepEqual(sent, [message]);
  assert.equal(await settings.mailer.current(), null);
});

await test('a user name with no password is no transport', async () => {
  const mail = stored.mail;
  assert.notEqual(mail, null);
  if (mail === null) return;
  const { settings } = decider({
    ...stored,
    mail: { ...mail, passwordSealed: null },
  });
  assert.equal(
    settings.environment.mailUsable({ ...mail, passwordSealed: null }),
    false,
  );
  assert.equal(await settings.mailer.available(), false);
  assert.equal(
    settings.environment.mailUsable({
      ...mail,
      username: null,
      passwordSealed: null,
    }),
    true,
  );
});

await test('a password that this key cannot open is no transport', async () => {
  const sealedElsewhere = createMailPasswordSeal(`${secret}-old`).seal('x');
  const mail = stored.mail;
  assert.notEqual(mail, null);
  if (mail === null) return;
  const { settings } = decider({
    ...stored,
    mail: { ...mail, passwordSealed: sealedElsewhere },
  });
  assert.equal(await settings.mailer.available(), false);
  assert.equal((await settings.mailView()).passwordStored, false);
});

await test('the environment wins over the stored row and is locked', async () => {
  const sent: MailMessage[] = [];
  const { settings, connected } = decider(
    stored,
    {
      TIDYNOTEBOOK_SMTP_URL: 'smtps://user:secret@smtp.env.example:465',
      TIDYNOTEBOOK_MAIL_FROM: 'Env <env@example.com>',
    },
    {
      send: (next) => {
        sent.push(next);
        return Promise.resolve();
      },
    },
  );
  assert.equal(settings.environment.mail, true);
  await settings.mailer.send(message);
  assert.equal(connected.length, 0);
  assert.equal(sent.length, 1);
  const view = await settings.mailView();
  assert.equal(view.source, 'environment');
  assert.equal(view.host, 'smtp.env.example');
  assert.equal(view.port, 465);
  assert.equal(view.security, 'tls');
  assert.equal(view.username, 'user');
  assert.equal(view.sender, 'Env <env@example.com>');
  assert.ok(!JSON.stringify(view).includes('secret'));
});

await test('the mail fields of the environment show as written and lock the row', async () => {
  const { settings } = decider(
    stored,
    {
      TIDYNOTEBOOK_SMTP_HOST: 'smtp.env.example',
      TIDYNOTEBOOK_SMTP_PORT: '587',
      TIDYNOTEBOOK_SMTP_SECURITY: 'starttls',
      TIDYNOTEBOOK_SMTP_USERNAME: 'me@env.example',
      TIDYNOTEBOOK_SMTP_PASSWORD: 'p@ss:w/rd',
      TIDYNOTEBOOK_MAIL_FROM: 'Env <env@example.com>',
    },
    { send: () => Promise.resolve() },
  );
  assert.equal(settings.environment.mail, true);
  const view = await settings.mailView();
  assert.deepEqual(view, {
    source: 'environment',
    host: 'smtp.env.example',
    port: 587,
    security: 'starttls',
    username: 'me@env.example',
    sender: 'Env <env@example.com>',
    passwordStored: false,
  });
  assert.ok(!JSON.stringify(view).includes('p@ss'));
});

await test('the documents apply when both exist and a text is served at once', async () => {
  const terms = { kind: 'text' as const, text: '# Terms', version: 't1' };
  const one = decider({ ...emptyInstallationSettings, terms });
  const partial = await one.settings.legal();
  assert.equal(partial.source, 'application');
  assert.equal(partial.documents, null);
  assert.equal(partial.texts.terms, '# Terms');
  const both = decider({
    ...emptyInstallationSettings,
    terms,
    privacy: {
      kind: 'address',
      url: 'https://example.com/privacy',
      version: 'p1',
    },
  });
  const legal = await both.settings.legal();
  assert.deepEqual(legal.documents, {
    terms: { url: 'https://notes.example.com/legal/terms', version: 't1' },
    privacy: { url: 'https://example.com/privacy', version: 'p1' },
  });
  assert.equal(legal.texts.privacy, null);
  assert.equal(
    (await decider(emptyInstallationSettings).settings.legal()).source,
    'none',
  );
});

await test('documents that the environment names win', async () => {
  const { settings } = decider(
    {
      ...emptyInstallationSettings,
      terms: { kind: 'text', text: '# Stored', version: 's' },
    },
    {
      TIDYNOTEBOOK_TERMS_URL: 'https://example.com/terms',
      TIDYNOTEBOOK_TERMS_VERSION: 'e1',
      TIDYNOTEBOOK_PRIVACY_URL: 'https://example.com/privacy',
      TIDYNOTEBOOK_PRIVACY_VERSION: 'e2',
    },
  );
  const legal = await settings.legal();
  assert.equal(legal.source, 'environment');
  assert.equal(settings.environment.legalDocuments, true);
  assert.equal(legal.documents?.terms.version, 'e1');
  assert.equal(legal.texts.terms, null);
});

await test('a registration policy that the environment names is locked', () => {
  // With no variable an administrator sets the policy.
  assert.equal(
    decider(emptyInstallationSettings).settings.environment.registrationPolicy,
    false,
  );
  assert.equal(
    decider(emptyInstallationSettings, {
      TIDYNOTEBOOK_REGISTRATION_POLICY: 'invitation',
    }).settings.environment.registrationPolicy,
    true,
  );
});

await test('a template takes the host of the origin', () => {
  const { settings } = decider(emptyInstallationSettings);
  assert.match(
    settings.template('terms'),
    /Tidy Notebook at notes\.example\.com/,
  );
  assert.match(
    settings.template('privacy'),
    /Tidy Notebook at notes\.example\.com/,
  );
});

await test('the support address reaches stored transports and the mailer', async () => {
  const url = 'https://help.example.test/';
  const { settings } = decider(stored, { TIDYNOTEBOOK_MAIL_SUPPORT_URL: url });
  assert.equal(settings.mailer.supportUrl, url);
  assert.equal((await settings.mailer.current())?.supportUrl, url);
});

await test('stored transports keep prototype methods and their receiver', async () => {
  class ConnectedTransport {
    readonly sent: MailMessage[] = [];
    send(next: MailMessage): Promise<void> {
      this.sent.push(next);
      return Promise.resolve();
    }
  }
  const connected = new ConnectedTransport();
  const supportUrl = 'https://support.example.test/help';
  const settings = createInstallationSettings({
    config: loadServerConfig({
      ...base,
      TIDYNOTEBOOK_MAIL_SUPPORT_URL: supportUrl,
    }),
    reader: { installationSettings: () => Promise.resolve(stored) },
    environmentMail: null,
    environmentTexts: { terms: null, privacy: null },
    passwordSeal: seal,
    connect: () => connected,
  });
  const current = await settings.mailer.current();
  assert.ok(current);
  assert.equal(current.supportUrl, supportUrl);
  await current.send(message);
  await settings.mailer.send(message);
  assert.deepEqual(connected.sent, [message, message]);
});

await test('no message skips the guard, whatever its transport is', async () => {
  const row: StoredInstallationSettings = {
    ...emptyInstallationSettings,
    mail: {
      host: 'smtp.example.com',
      port: 587,
      security: 'starttls',
      username: null,
      passwordSealed: null,
      sender: 'a@example.com',
    },
  };
  const send = (): Promise<void> => Promise.resolve();
  for (const environmentMail of [null, { send }]) {
    const guarded: unknown[] = [];
    const { mailer } = createInstallationSettings({
      config: loadServerConfig(base),
      reader: { installationSettings: () => Promise.resolve(row) },
      environmentMail,
      environmentTexts: { terms: null, privacy: null },
      passwordSeal: seal,
      connect: () => ({ send }),
      guardMail: (transport) => ({
        send: (next, priority) => {
          guarded.push(priority);
          return transport.send(next, priority);
        },
      }),
    });
    await mailer.send(message, 'recovery');
    await (await mailer.current())?.send(message);
    assert.deepEqual(guarded, ['recovery', undefined]);
  }
});
