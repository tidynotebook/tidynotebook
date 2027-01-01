import assert from 'node:assert/strict';
import test from 'node:test';
import { ApplicationShellError } from './plugins/static-assets.ts';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importPartBytes, maxArchiveBytes } from '@tidynotebook/core';
import { developmentPasswords } from '@tidynotebook/storage-server';
import {
  ConfigError,
  loadLegalTexts,
  loadProtectedEnvironment,
  loadServerConfig,
  maxLegalDocumentBytes,
  mebibyte,
  objectStoreSettings,
  optionalVariables,
  protectedFiles,
  serverVariables,
  startFailureMessage,
  templateBlanks,
} from './config.ts';
import { sentryVariables } from './telemetry/settings.ts';

const valid: Record<string, string> = {
  TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
  TIDYNOTEBOOK_DATABASE_URL:
    'postgres://notesapp:notesapp@127.0.0.1:5432/notesapp',
  TIDYNOTEBOOK_AUTH_DATABASE_URL:
    'postgres://notesapp_auth:notesapp_auth@127.0.0.1:5432/notesapp',
  TIDYNOTEBOOK_STORAGE_ROOT: '/var/lib/notesapp',
  TIDYNOTEBOOK_AUTH_SECRET: 'test-secret-value-for-integration-checks',
  TIDYNOTEBOOK_LOG_LEVEL: 'warn',
  TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
  TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
  TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
};

/** @param overrides values that replace or remove an entry. */
function environment(
  overrides: Readonly<Record<string, string | undefined>>,
): Record<string, string | undefined> {
  return { ...valid, ...overrides };
}

await test('a complete environment produces a configuration', () => {
  const config = loadServerConfig(valid);
  assert.equal(config.origin, 'http://127.0.0.1');
  assert.deepEqual(config.servedOrigins, [
    { origin: 'http://127.0.0.1', role: 'application' },
  ]);
  assert.equal(config.logLevel, 'warn');
  assert.equal(config.limits.bodyBytes, 1048576);
  assert.equal(config.limits.headerBytes, 16384);
  assert.equal(config.limits.requestTimeoutMs, 60000);
  assert.equal(config.limits.uploadIdleTimeoutMs, 10000);
  const shared = { windowSeconds: 60, max: 100 };
  assert.deepEqual(config.rateLimit, {
    ...shared,
    ingestMax: 30,
    routes: {
      signUp: shared,
      signIn: shared,
      signInAccount: null,
      passwordReset: shared,
      addressMail: { windowSeconds: 3600, max: 3 },
    },
  });
  assert.deepEqual(config.analytics, { sink: 'off' });
});

await test('every body limit is one field of the limits', () => {
  // The upload carries one file in a multipart body, so its body bound
  // holds its file bound and the room of the form around it.
  const { limits } = loadServerConfig(valid);
  assert.equal(limits.attachmentBytes, 20 * mebibyte);
  // The import takes every archive that an export writes (issue 243).
  assert.equal(limits.archiveBytes, maxArchiveBytes);
  assert.ok(limits.uploadBodyBytes > limits.attachmentBytes);
  // An import sends its archive in parts of the bytes alone.
  assert.equal(limits.importPartBytes, importPartBytes);
  assert.ok(limits.importPartBytes < limits.archiveBytes);
});

await test('the public route rate limit is explicit and configurable', () => {
  assert.deepEqual(
    loadServerConfig(
      environment({
        TIDYNOTEBOOK_RATE_LIMIT_WINDOW_S: '30',
        TIDYNOTEBOOK_RATE_LIMIT_MAX: '8',
        TIDYNOTEBOOK_INGEST_RATE_LIMIT_MAX: '12',
      }),
    ).rateLimit,
    {
      windowSeconds: 30,
      max: 8,
      ingestMax: 12,
      routes: {
        signUp: { windowSeconds: 30, max: 8 },
        signIn: { windowSeconds: 30, max: 8 },
        signInAccount: null,
        passwordReset: { windowSeconds: 30, max: 8 },
        addressMail: { windowSeconds: 3600, max: 3 },
      },
    },
  );
});

await test('each route limit is configurable and keeps the shared one when unset', () => {
  const { routes } = loadServerConfig(
    environment({
      TIDYNOTEBOOK_RATE_LIMIT_WINDOW_S: '30',
      TIDYNOTEBOOK_RATE_LIMIT_MAX: '8',
      TIDYNOTEBOOK_SIGNUP_RATE_LIMIT_MAX: '5',
      TIDYNOTEBOOK_SIGNUP_RATE_LIMIT_WINDOW_S: '3600',
      TIDYNOTEBOOK_SIGNIN_RATE_LIMIT_MAX: '10',
      TIDYNOTEBOOK_SIGNIN_ACCOUNT_RATE_LIMIT_MAX: '6',
      TIDYNOTEBOOK_SIGNIN_ACCOUNT_RATE_LIMIT_WINDOW_S: '900',
      TIDYNOTEBOOK_PASSWORD_RESET_RATE_LIMIT_WINDOW_S: '600',
      TIDYNOTEBOOK_ADDRESS_MAIL_LIMIT_MAX: '2',
    }),
  ).rateLimit;
  assert.deepEqual(routes, {
    signUp: { windowSeconds: 3600, max: 5 },
    signIn: { windowSeconds: 30, max: 10 },
    signInAccount: { windowSeconds: 900, max: 6 },
    passwordReset: { windowSeconds: 600, max: 8 },
    addressMail: { windowSeconds: 3600, max: 2 },
  });
  // A window alone does not turn on the account limit of a sign-in.
  assert.equal(
    loadServerConfig(
      environment({ TIDYNOTEBOOK_SIGNIN_ACCOUNT_RATE_LIMIT_WINDOW_S: '900' }),
    ).rateLimit.routes.signInAccount,
    null,
  );
  assert.throws(
    () =>
      loadServerConfig(
        environment({ TIDYNOTEBOOK_SIGNIN_RATE_LIMIT_MAX: '0' }),
      ),
    ConfigError,
  );
});

await test('a named analytics sink that is not complete stops startup', () => {
  assert.throws(
    () => loadServerConfig(environment({ TIDYNOTEBOOK_ANALYTICS: 'posthog' })),
    (error) =>
      error instanceof ConfigError &&
      error.issues.some((issue) =>
        issue.startsWith('TIDYNOTEBOOK_ANALYTICS_ID_KEY:'),
      ),
  );
  assert.deepEqual(
    loadServerConfig(
      environment({
        TIDYNOTEBOOK_ANALYTICS: 'log',
        TIDYNOTEBOOK_ANALYTICS_ID_KEY: 'x'.repeat(32),
      }),
    ).analytics,
    {
      sink: 'log',
      idKey: 'x'.repeat(32),
      policy: { minPriority: 'p2', disabledEvents: [] },
    },
  );
});

await test('a development password stops an installation that others can reach', () => {
  const local = {
    TIDYNOTEBOOK_ORIGIN: 'http://fix-ui.localhost:7200',
    TIDYNOTEBOOK_HOST: '127.0.0.1',
    TIDYNOTEBOOK_PORT: '7201',
    TIDYNOTEBOOK_DATABASE_URL: `postgres://notesapp_app:${developmentPasswords.runtime}@127.0.0.1:5432/notesapp_dev_fix_ui`,
  };
  assert.equal(
    loadServerConfig(environment(local)).origin,
    local.TIDYNOTEBOOK_ORIGIN,
  );
  for (const change of [
    { TIDYNOTEBOOK_ORIGIN: 'https://notes.example.com' },
    { TIDYNOTEBOOK_HOST: '0.0.0.0' },
    { TIDYNOTEBOOK_ADDITIONAL_ORIGINS: 'http://notes.example.com' },
  ])
    assert.throws(
      () => loadServerConfig(environment({ ...local, ...change })),
      (error) =>
        error instanceof ConfigError &&
        error.issues.some((issue) =>
          issue.startsWith(
            'TIDYNOTEBOOK_DATABASE_URL: this password is public',
          ),
        ),
    );
});

await test('the identity connection must use its own role', () => {
  assert.throws(
    () =>
      loadServerConfig(
        environment({
          TIDYNOTEBOOK_AUTH_DATABASE_URL: valid.TIDYNOTEBOOK_DATABASE_URL,
        }),
      ),
    (error: unknown) =>
      error instanceof ConfigError &&
      error.issues.some((issue) =>
        issue.includes('TIDYNOTEBOOK_AUTH_DATABASE_URL'),
      ),
  );
});

await test('a mail transport needs a sender address', () => {
  assert.throws(
    () =>
      loadServerConfig(
        environment({ TIDYNOTEBOOK_SMTP_URL: 'smtps://mail.invalid' }),
      ),
    (error: unknown) =>
      error instanceof ConfigError &&
      error.issues.some((issue) => issue.includes('TIDYNOTEBOOK_MAIL_FROM')),
  );
  assert.equal(loadServerConfig(valid).mail, null);
});

await test('the sender of a mail server as one URL is checked', () => {
  const smtpUrl = 'smtps://user:secret@mail.invalid';
  const mail = (from: string) =>
    environment({
      TIDYNOTEBOOK_SMTP_URL: smtpUrl,
      TIDYNOTEBOOK_MAIL_FROM: from,
    });
  // Regression: the server started with these senders, and then each message
  // failed.
  for (const from of ['not an address', 'nobody', 'a@b@example.com'])
    assert.throws(
      () => loadServerConfig(mail(from)),
      (error: unknown) =>
        error instanceof ConfigError &&
        error.issues.length === 1 &&
        error.issues.every(
          (issue) =>
            issue.startsWith('TIDYNOTEBOOK_MAIL_FROM: ') &&
            !issue.includes(from) &&
            !issue.includes('secret'),
        ),
      from,
    );
  // Each of these senders sends a message, so the start keeps it as written.
  for (const from of [
    'me@example.com',
    'Notes @ home <notes@example.com>',
    'Notes <Notes@Example.COM>',
    'Notes \\ Home <notes@example.com>',
    'notes@example.com (Notes)',
    'Notes notes@example.com',
    'Notes < notes@example.com >',
    'Notes <notes@example.com>,',
    '"Say \\"hi\\"" <notes@example.com>',
    'Notes "x" <notes@example.com>',
    'A <a@example.com>, B <b@example.com>',
    '"john doe"@example.com',
  ])
    assert.deepEqual(
      loadServerConfig(mail(from)).mail,
      { kind: 'url', smtpUrl, from },
      from,
    );
});

/** The mail server of a Proton account, as separate fields. */
const mailFields: Readonly<Record<string, string>> = {
  TIDYNOTEBOOK_SMTP_HOST: 'smtp.protonmail.ch',
  TIDYNOTEBOOK_SMTP_PORT: '587',
  TIDYNOTEBOOK_SMTP_SECURITY: 'starttls',
  TIDYNOTEBOOK_SMTP_USERNAME: 'me@example.com',
  TIDYNOTEBOOK_SMTP_PASSWORD: 'p@ss:w/rd?#%',
  TIDYNOTEBOOK_MAIL_FROM: 'Tidy Notebook <me@example.com>',
};

/** The issues of an environment that must stop the start. */
function refusal(overrides: Readonly<Record<string, string | undefined>>) {
  try {
    loadServerConfig(environment(overrides));
  } catch (error) {
    if (error instanceof ConfigError) return error.issues;
    throw error;
  }
  return assert.fail('the environment was accepted');
}

await test('the mail server can be named as separate fields', () => {
  // A user name that is an address and a password with reserved characters
  // reach the transport as written, with no percent encoding (issue 214).
  assert.deepEqual(loadServerConfig(environment(mailFields)).mail, {
    kind: 'fields',
    fields: {
      host: 'smtp.protonmail.ch',
      port: 587,
      security: 'starttls',
      username: 'me@example.com',
      password: 'p@ss:w/rd?#%',
      sender: 'Tidy Notebook <me@example.com>',
    },
  });
});

await test('a mail server with no sign-in needs no user name', () => {
  const config = loadServerConfig(
    environment({
      ...mailFields,
      TIDYNOTEBOOK_SMTP_USERNAME: undefined,
      TIDYNOTEBOOK_SMTP_PASSWORD: undefined,
      TIDYNOTEBOOK_SMTP_SECURITY: 'none',
    }),
  );
  assert.equal(config.mail?.kind, 'fields');
  if (config.mail?.kind !== 'fields') return;
  assert.equal(config.mail.fields.username, null);
  assert.equal(config.mail.fields.password, null);
});

await test('the mail server is one URL or the fields, never both', () => {
  const issues = refusal({
    ...mailFields,
    TIDYNOTEBOOK_SMTP_URL: 'smtps://user:secret@smtp.example.com:465',
  });
  assert.equal(issues.length, 1);
  assert.match(issues[0] ?? '', /^TIDYNOTEBOOK_SMTP_URL: /);
  assert.match(issues[0] ?? '', /TIDYNOTEBOOK_SMTP_HOST/);
  assert.ok(!issues.join('\n').includes('secret'));
  assert.ok(!issues.join('\n').includes('p@ss'));
});

await test('each missing field of the mail server is named', () => {
  assert.deepEqual(
    refusal({ TIDYNOTEBOOK_SMTP_USERNAME: 'me@example.com' }).map(
      (issue) => issue.split(':')[0],
    ),
    [
      'TIDYNOTEBOOK_SMTP_HOST',
      'TIDYNOTEBOOK_SMTP_PORT',
      'TIDYNOTEBOOK_SMTP_SECURITY',
      'TIDYNOTEBOOK_SMTP_PASSWORD',
      'TIDYNOTEBOOK_MAIL_FROM',
    ],
  );
  assert.deepEqual(
    refusal({ ...mailFields, TIDYNOTEBOOK_SMTP_USERNAME: undefined }).map(
      (issue) => issue.split(':')[0],
    ),
    ['TIDYNOTEBOOK_SMTP_USERNAME'],
  );
});

await test('a field of the mail server that is not valid is refused', () => {
  const cases: readonly [Record<string, string>, string][] = [
    [
      { TIDYNOTEBOOK_SMTP_HOST: 'smtps://smtp.example.com' },
      'TIDYNOTEBOOK_SMTP_HOST',
    ],
    [
      { TIDYNOTEBOOK_SMTP_HOST: 'smtp.example.com:465' },
      'TIDYNOTEBOOK_SMTP_HOST',
    ],
    [{ TIDYNOTEBOOK_SMTP_PORT: '70000' }, 'TIDYNOTEBOOK_SMTP_PORT'],
    [{ TIDYNOTEBOOK_SMTP_PORT: 'abc' }, '/TIDYNOTEBOOK_SMTP_PORT'],
    [{ TIDYNOTEBOOK_SMTP_SECURITY: 'ssl' }, '/TIDYNOTEBOOK_SMTP_SECURITY'],
    [{ TIDYNOTEBOOK_MAIL_FROM: 'not an address' }, 'TIDYNOTEBOOK_MAIL_FROM'],
  ];
  for (const [overrides, name] of cases) {
    const issues = refusal({ ...mailFields, ...overrides });
    assert.ok(
      issues.some((issue) => issue.startsWith(`${name}:`)),
      `${JSON.stringify(overrides)}: ${issues.join(' | ')}`,
    );
    assert.ok(!issues.join('\n').includes('p@ss'));
  }
});

await test('the mail password can come from a protected file', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tidynotebook-mail-'));
  try {
    const path = join(directory, 'smtp_password');
    await writeFile(path, 'p@ss:w/rd?#%\n');
    const loaded = await loadProtectedEnvironment(
      environment({
        ...mailFields,
        TIDYNOTEBOOK_SMTP_PASSWORD: undefined,
        TIDYNOTEBOOK_SMTP_PASSWORD_FILE: path,
      }),
    );
    const config = loadServerConfig(loaded);
    assert.equal(config.mail?.kind, 'fields');
    if (config.mail?.kind !== 'fields') return;
    assert.equal(config.mail.fields.password, 'p@ss:w/rd?#%');
    // A space at either end of a password is part of it, as in the variable.
    await writeFile(path, ' spaced pass \n');
    const spaced = loadServerConfig(
      await loadProtectedEnvironment(
        environment({
          ...mailFields,
          TIDYNOTEBOOK_SMTP_PASSWORD: undefined,
          TIDYNOTEBOOK_SMTP_PASSWORD_FILE: path,
        }),
      ),
    );
    assert.equal(
      spaced.mail?.kind === 'fields' ? spaced.mail.fields.password : null,
      ' spaced pass ',
    );
    await assert.rejects(
      loadProtectedEnvironment(
        environment({ ...mailFields, TIDYNOTEBOOK_SMTP_PASSWORD_FILE: path }),
      ),
      (error: unknown) =>
        error instanceof ConfigError &&
        error.issues.some((issue) =>
          issue.startsWith('TIDYNOTEBOOK_SMTP_PASSWORD: '),
        ),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test('the listening socket has a default and takes named values', () => {
  assert.deepEqual(loadServerConfig(valid).listen, {
    host: '0.0.0.0',
    port: 3000,
  });
  assert.deepEqual(
    loadServerConfig(
      environment({
        TIDYNOTEBOOK_HOST: '127.0.0.1',
        TIDYNOTEBOOK_PORT: '8080',
      }),
    ).listen,
    { host: '127.0.0.1', port: 8080 },
  );
});

await test('the public port of the origin is not the listening port', () => {
  // The proxy in front publishes 8443, and the server listens on the port that
  // names it.
  assert.deepEqual(
    loadServerConfig(
      environment({
        TIDYNOTEBOOK_ORIGIN: 'https://notes.example.com:8443',
        TIDYNOTEBOOK_PORT: '3000',
      }),
    ).listen,
    { host: '0.0.0.0', port: 3000 },
  );
});

await test('an origin with a port needs a listening port', () => {
  assert.throws(
    () =>
      loadServerConfig(
        environment({ TIDYNOTEBOOK_ORIGIN: 'https://notes.example.com:8443' }),
      ),
    (error: unknown) =>
      error instanceof ConfigError &&
      error.issues.some((issue) => issue.startsWith('TIDYNOTEBOOK_PORT:')),
  );
  // The default port of the scheme names no port at all, so it asks for
  // nothing.
  assert.equal(
    loadServerConfig(
      environment({ TIDYNOTEBOOK_ORIGIN: 'https://notes.example.com:443' }),
    ).listen.port,
    3000,
  );
});

await test('a listening port outside the range stops startup', () => {
  for (const value of ['0', '65536', '99999', 'http']) {
    assert.throws(
      () => loadServerConfig(environment({ TIDYNOTEBOOK_PORT: value })),
      (error: unknown) => error instanceof ConfigError,
    );
  }
});

await test('the operator API has its own port only when one is named', () => {
  const plain = loadServerConfig(valid);
  assert.equal(plain.operatorListen, null);
  assert.equal(plain.edgeGate.operatorListener, false);
  const split = loadServerConfig(
    environment({
      TIDYNOTEBOOK_HOST: '::',
      TIDYNOTEBOOK_OPERATOR_PORT: '3001',
    }),
  );
  assert.deepEqual(split.operatorListen, { host: '::', port: 3001 });
  assert.equal(split.edgeGate.operatorListener, true);
  for (const value of ['0', '65536', 'http', '3000']) {
    assert.throws(
      () =>
        loadServerConfig(environment({ TIDYNOTEBOOK_OPERATOR_PORT: value })),
      (error: unknown) => error instanceof ConfigError,
      value,
    );
  }
});

await test('a deployment trusts no proxy until it names one', () => {
  assert.deepEqual(loadServerConfig(valid).trustedProxies, []);
  assert.deepEqual(
    loadServerConfig(environment({ TIDYNOTEBOOK_TRUSTED_PROXIES: '' }))
      .trustedProxies,
    [],
  );
  assert.deepEqual(
    loadServerConfig(
      environment({ TIDYNOTEBOOK_TRUSTED_PROXIES: '10.5.0.2, uniquelocal' }),
    ).trustedProxies,
    ['10.5.0.2', 'uniquelocal'],
  );
});

await test('a proxy that is not an address or a range stops startup', () => {
  assert.throws(
    () =>
      loadServerConfig(
        environment({ TIDYNOTEBOOK_TRUSTED_PROXIES: 'proxy.example.com' }),
      ),
    (error: unknown) =>
      error instanceof ConfigError &&
      error.issues.some((issue) =>
        issue.startsWith('TIDYNOTEBOOK_TRUSTED_PROXIES:'),
      ),
  );
});

await test('the stop of the server has a default and takes a named value', () => {
  assert.deepEqual(loadServerConfig(valid).shutdown, {
    gracePeriodMs: 5000,
    deadlineMs: 20000,
  });
  // A deployment with no proxy in front reports the stop and closes at once.
  assert.deepEqual(
    loadServerConfig(
      environment({
        TIDYNOTEBOOK_SHUTDOWN_GRACE_MS: '0',
        TIDYNOTEBOOK_SHUTDOWN_DEADLINE_MS: '9000',
      }),
    ).shutdown,
    { gracePeriodMs: 0, deadlineMs: 9000 },
  );
});

await test('the stop deadline must be longer than the grace period', () => {
  assert.throws(
    () =>
      loadServerConfig(
        environment({
          TIDYNOTEBOOK_SHUTDOWN_GRACE_MS: '9000',
          TIDYNOTEBOOK_SHUTDOWN_DEADLINE_MS: '9000',
        }),
      ),
    (error: unknown) =>
      error instanceof ConfigError &&
      error.issues.some((issue) =>
        issue.includes('TIDYNOTEBOOK_SHUTDOWN_DEADLINE_MS'),
      ),
  );
  assert.throws(
    () =>
      loadServerConfig(environment({ TIDYNOTEBOOK_SHUTDOWN_GRACE_MS: '-1' })),
    (error: unknown) => error instanceof ConfigError,
  );
});

await test('the stall limit is off, or longer than the time to its report', () => {
  const limitOf = (value?: string): number =>
    loadServerConfig(
      environment(
        value === undefined ? {} : { TIDYNOTEBOOK_STALL_LIMIT_MS: value },
      ),
    ).stallLimitMs;
  assert.equal(limitOf(), 120_000);
  assert.equal(limitOf('0'), 0);
  assert.equal(limitOf('20000'), 20_000);
  assert.throws(
    () => limitOf('10000'),
    (error: unknown) =>
      error instanceof ConfigError &&
      error.issues.some((issue) =>
        issue.includes('TIDYNOTEBOOK_STALL_LIMIT_MS'),
      ),
  );
});

await test('the upload idle bound takes the configured value', () => {
  assert.equal(
    loadServerConfig(
      environment({ TIDYNOTEBOOK_UPLOAD_IDLE_TIMEOUT_MS: '2500' }),
    ).limits.uploadIdleTimeoutMs,
    2500,
  );
});

await test('the upload idle bound must be shorter than the request bound', () => {
  // An idle bound that is not shorter never applies, because the request
  // bound covers the whole body and always fires first.
  for (const value of ['60000', '90000']) {
    assert.throws(
      () =>
        loadServerConfig(
          environment({ TIDYNOTEBOOK_UPLOAD_IDLE_TIMEOUT_MS: value }),
        ),
      (error: unknown) =>
        error instanceof ConfigError &&
        error.issues.some((issue) =>
          issue.includes('TIDYNOTEBOOK_UPLOAD_IDLE_TIMEOUT_MS'),
        ),
      value,
    );
  }
  // The shipped default of the idle bound also has to fit a short request
  // bound, so a deployment that shortens one must state the other.
  assert.throws(
    () =>
      loadServerConfig(
        environment({ TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '5000' }),
      ),
    (error: unknown) =>
      error instanceof ConfigError &&
      error.issues.some((issue) =>
        issue.includes('TIDYNOTEBOOK_UPLOAD_IDLE_TIMEOUT_MS'),
      ),
  );
});

await test('the session lifetime has a safe default', () => {
  assert.equal(loadServerConfig(valid).sessionMaxAgeSeconds, 604800);
});

await test('the log level defaults to info when it is absent', () => {
  assert.equal(
    loadServerConfig(environment({ TIDYNOTEBOOK_LOG_LEVEL: undefined }))
      .logLevel,
    'info',
  );
});

await test('an absent additional list serves the canonical origin only', () => {
  const config = loadServerConfig(
    environment({
      TIDYNOTEBOOK_ORIGIN: 'https://Notes.Example.com:8443',
      // The public port of the origin is not the listening port, so a public
      // port asks for the listening value.
      TIDYNOTEBOOK_PORT: '3000',
    }),
  );
  assert.equal(config.origin, 'https://notes.example.com:8443');
  assert.deepEqual(config.servedOrigins, [
    { origin: 'https://notes.example.com:8443', role: 'application' },
  ]);
});

await test('an additional origin joins the served list', () => {
  assert.deepEqual(
    loadServerConfig(
      environment({
        TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
        TIDYNOTEBOOK_ADDITIONAL_ORIGINS: 'http://localhost,http://[::1]:3000',
      }),
    ).servedOrigins.map((entry) => entry.origin),
    ['http://127.0.0.1', 'http://localhost', 'http://[::1]:3000'],
  );
});

await test('a missing variable stops startup', () => {
  assert.throws(
    () => loadServerConfig(environment({ TIDYNOTEBOOK_ORIGIN: undefined })),
    (error: unknown) =>
      error instanceof ConfigError &&
      error.issues.some((issue) => issue.includes('TIDYNOTEBOOK_ORIGIN')),
  );
});

await test('an empty variable stops startup', () => {
  assert.throws(
    () => loadServerConfig(environment({ TIDYNOTEBOOK_AUTH_SECRET: '' })),
    ConfigError,
  );
});

await test('a short authentication secret stops startup', () => {
  assert.throws(
    () => loadServerConfig(environment({ TIDYNOTEBOOK_AUTH_SECRET: 'short' })),
    (error: unknown) =>
      error instanceof ConfigError &&
      error.issues.some((issue) =>
        issue.includes(
          '/TIDYNOTEBOOK_AUTH_SECRET: must NOT have fewer than 32',
        ),
      ),
  );
});

await test('a malformed additional origin stops startup', () => {
  assert.throws(
    () =>
      loadServerConfig(
        environment({ TIDYNOTEBOOK_ADDITIONAL_ORIGINS: 'notes.test' }),
      ),
    (error: unknown) =>
      error instanceof ConfigError &&
      error.issues.some((issue) =>
        issue.startsWith('TIDYNOTEBOOK_ADDITIONAL_ORIGINS:'),
      ),
  );
});

await test('a removed host list stops startup and names the values to set', () => {
  // A deployment of 0.1 named its second host here. Dropping the value in
  // silence would narrow what the installation serves, and the person who runs
  // it would find out at the next sign-in.
  assert.throws(
    () =>
      loadServerConfig(
        environment({ TIDYNOTEBOOK_ALLOWED_HOSTS: '127.0.0.1,localhost' }),
      ),
    (error: unknown) =>
      error instanceof ConfigError &&
      error.issues.length === 1 &&
      error.issues.every(
        (issue) =>
          issue.startsWith('TIDYNOTEBOOK_ALLOWED_HOSTS:') &&
          issue.includes('TIDYNOTEBOOK_ADDITIONAL_ORIGINS'),
      ),
  );
});

await test('an unknown log level stops startup', () => {
  assert.throws(
    () => loadServerConfig(environment({ TIDYNOTEBOOK_LOG_LEVEL: 'chatty' })),
    ConfigError,
  );
});

await test('a non numeric limit stops startup', () => {
  assert.throws(
    () => loadServerConfig(environment({ TIDYNOTEBOOK_MAX_BODY_BYTES: '0' })),
    ConfigError,
  );
});

await test('a configuration error never repeats a rejected value', () => {
  try {
    loadServerConfig(environment({ TIDYNOTEBOOK_AUTH_SECRET: 'super-secret' }));
    assert.fail('the short secret was accepted');
  } catch (error) {
    assert.ok(error instanceof ConfigError);
    assert.equal(error.message.includes('super-secret'), false);
  }
});

await test('a failed start names each refused setting, and hides any other failure', () => {
  // A configuration error reaches the operator line by line, also when the
  // composition finds it after the configuration was read.
  assert.equal(
    startFailureMessage(
      new ConfigError([
        'TIDYNOTEBOOK_OPERATOR_TOKEN_FILE: the file cannot be read.',
        'TIDYNOTEBOOK_REGISTRATION_POLICY: the open policy needs a mail server.',
      ]),
      'the server could not start.',
    ),
    'Tidy Notebook: configuration error:\nTIDYNOTEBOOK_OPERATOR_TOKEN_FILE: the file cannot be read.\nTIDYNOTEBOOK_REGISTRATION_POLICY: the open policy needs a mail server.\n',
  );
  // The message of a driver can name a host, a file or a stack, so the
  // operator reads the general sentence instead.
  const driver = new Error('connect ECONNREFUSED 10.0.0.7:5432');
  assert.equal(
    startFailureMessage(driver, 'the server could not start.'),
    'Tidy Notebook: the server could not start.\n',
  );
  assert.equal(
    startFailureMessage('a thrown text', 'the server could not start.'),
    'Tidy Notebook: the server could not start.\n',
  );
});

await test('a build that is not whole names its repair, not the services', () => {
  const message = startFailureMessage(
    new ApplicationShellError(
      'names a link preview, but assets/ holds no single card. Build the web application again.',
    ),
    'the server could not start. Check that the database accepts connections.',
  );
  assert.equal(
    message,
    'Tidy Notebook: the built application shell names a link preview, but assets/ holds no single card. Build the web application again.\n',
  );
  assert.ok(!message.includes('database'));
});

await test('every optional setting reaches the container of the Compose file', async () => {
  // The Compose file passes a closed list of variables to the application.
  // A setting that the server reads and the list leaves out does nothing in a
  // container, whatever the operator writes in .env. Some settings come from
  // an override file that ships beside it: the mail transport, whose URL is a
  // secret, the files of the legal documents, which need a mounted directory,
  // an S3 compatible store, and the private signing key for browser reminders.
  const read = (path: string): Promise<string> =>
    readFile(new URL(`../../../${path}`, import.meta.url), 'utf8');
  const compose = await read('docker-compose.yml');
  const byOverride: Readonly<Record<string, string>> = {
    TIDYNOTEBOOK_PUSH_VAPID_PRIVATE_KEY: 'docker/compose.web-push.yaml',
    TIDYNOTEBOOK_SMTP_URL: 'docker/compose.mail-url.yaml',
    TIDYNOTEBOOK_SMTP_HOST: 'docker/compose.mail.yaml',
    TIDYNOTEBOOK_SMTP_PORT: 'docker/compose.mail.yaml',
    TIDYNOTEBOOK_SMTP_SECURITY: 'docker/compose.mail.yaml',
    TIDYNOTEBOOK_SMTP_USERNAME: 'docker/compose.mail.yaml',
    TIDYNOTEBOOK_SMTP_PASSWORD: 'docker/compose.mail.yaml',
    TIDYNOTEBOOK_MAIL_FROM: 'docker/compose.mail.yaml',
    TIDYNOTEBOOK_TERMS_FILE: 'docker/compose.legal.yaml',
    TIDYNOTEBOOK_PRIVACY_FILE: 'docker/compose.legal.yaml',
    // An S3 compatible store has a key pair, which is a secret.
    TIDYNOTEBOOK_OBJECT_STORE: 'docker/compose.s3.yaml',
    TIDYNOTEBOOK_S3_BUCKET: 'docker/compose.s3.yaml',
    TIDYNOTEBOOK_S3_REGION: 'docker/compose.s3.yaml',
    TIDYNOTEBOOK_S3_ENDPOINT: 'docker/compose.s3.yaml',
    TIDYNOTEBOOK_S3_ACCESS_KEY_ID: 'docker/compose.s3.yaml',
    TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY: 'docker/compose.s3.yaml',
    // Product analytics is off unless an operator adds its file. The keys
    // are secrets.
    TIDYNOTEBOOK_ANALYTICS: 'docker/compose.analytics.yaml',
    TIDYNOTEBOOK_ANALYTICS_ID_KEY: 'docker/compose.analytics.yaml',
    TIDYNOTEBOOK_ANALYTICS_MIN_PRIORITY: 'docker/compose.analytics.yaml',
    TIDYNOTEBOOK_ANALYTICS_DISABLED_EVENTS: 'docker/compose.analytics.yaml',
    TIDYNOTEBOOK_ANALYTICS_HOSTED: 'docker/compose.analytics-posthog.yaml',
    TIDYNOTEBOOK_ANALYTICS_HOSTED_ORIGIN:
      'docker/compose.analytics-posthog.yaml',
    TIDYNOTEBOOK_ANALYTICS_ENVIRONMENT: 'docker/compose.analytics-posthog.yaml',
    TIDYNOTEBOOK_ANALYTICS_POSTHOG_KEY: 'docker/compose.analytics-posthog.yaml',
    // The Turnstile check of a sign-up is off unless an operator adds its
    // file. The secret key is a secret.
    TIDYNOTEBOOK_SIGNUP_TURNSTILE: 'docker/compose.turnstile.yaml',
    TIDYNOTEBOOK_TURNSTILE_SITE_KEY: 'docker/compose.turnstile.yaml',
    TIDYNOTEBOOK_TURNSTILE_SECRET_KEY: 'docker/compose.turnstile.yaml',
    // The sign-in with Google is off unless an operator adds its file. The
    // client secret is a secret.
    TIDYNOTEBOOK_GOOGLE_CLIENT_ID: 'docker/compose.google.yaml',
    TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET: 'docker/compose.google.yaml',
    TIDYNOTEBOOK_GOOGLE_ACCOUNT_BUTTON: 'docker/compose.google.yaml',
  };
  const protectedFile = (name: string): string | undefined =>
    Object.entries(protectedFiles).find(([secret]) => secret === name)?.[1];
  for (const name of [...optionalVariables, ...sentryVariables]) {
    // A secret arrives as its protected file, because a file is the form
    // that Compose mounts. The Compose files never set the variable of a
    // secret.
    const file = protectedFile(name);
    const variable = file ?? name;
    const override = byOverride[name];
    const source = override === undefined ? compose : await read(override);
    if (override !== undefined)
      assert.doesNotMatch(
        compose,
        new RegExp(`^ +${name}(_FILE)?:`, 'm'),
        name,
      );
    assert.match(source, new RegExp(`^ +${variable}:`, 'm'), variable);
    if (file !== undefined)
      assert.doesNotMatch(source, new RegExp(`^ +${name}:`, 'm'), name);
  }
});

await test('the legal documents come all four or not at all', () => {
  assert.equal(loadServerConfig(environment({})).legalDocuments, null);
  const named = loadServerConfig(
    environment({
      TIDYNOTEBOOK_TERMS_URL: 'https://example.test/terms',
      TIDYNOTEBOOK_TERMS_VERSION: '2026-09',
      TIDYNOTEBOOK_PRIVACY_URL: 'https://example.test/privacy',
      TIDYNOTEBOOK_PRIVACY_VERSION: '3',
    }),
  );
  assert.deepEqual(named.legalDocuments, {
    terms: { url: 'https://example.test/terms', version: '2026-09' },
    privacy: { url: 'https://example.test/privacy', version: '3' },
  });
  assert.throws(
    () =>
      loadServerConfig(
        environment({
          TIDYNOTEBOOK_TERMS_URL: 'https://example.test/terms',
          TIDYNOTEBOOK_TERMS_VERSION: '1',
        }),
      ),
    /each with an address or a file and a version, or name none of them/,
  );
  assert.throws(
    () =>
      loadServerConfig(
        environment({
          TIDYNOTEBOOK_TERMS_URL: 'ftp://example.test/terms',
          TIDYNOTEBOOK_TERMS_VERSION: '1',
          TIDYNOTEBOOK_PRIVACY_URL: 'https://example.test/privacy',
          TIDYNOTEBOOK_PRIVACY_VERSION: '1',
        }),
      ),
    /TIDYNOTEBOOK_TERMS_URL: name a full http or https address/,
  );
});

await test('a legal document comes from an address or a file, never both', () => {
  const served = loadServerConfig(
    environment({
      TIDYNOTEBOOK_TERMS_FILE: '/etc/notesapp/legal/terms.md',
      TIDYNOTEBOOK_TERMS_VERSION: '2026-10-01',
      TIDYNOTEBOOK_PRIVACY_URL: 'https://example.test/privacy',
      TIDYNOTEBOOK_PRIVACY_VERSION: '3',
    }),
  );
  // A document that a file holds takes the address of its page on the
  // canonical origin, so every screen links it as any other document.
  assert.deepEqual(served.legalDocuments, {
    terms: { url: 'http://127.0.0.1/legal/terms', version: '2026-10-01' },
    privacy: { url: 'https://example.test/privacy', version: '3' },
  });
  assert.deepEqual(served.legalFiles, {
    terms: '/etc/notesapp/legal/terms.md',
    privacy: null,
  });
  assert.deepEqual(loadServerConfig(environment({})).legalFiles, {
    terms: null,
    privacy: null,
  });
  assert.throws(
    () =>
      loadServerConfig(
        environment({
          TIDYNOTEBOOK_TERMS_URL: 'https://example.test/terms',
          TIDYNOTEBOOK_TERMS_FILE: '/etc/notesapp/legal/terms.md',
          TIDYNOTEBOOK_TERMS_VERSION: '1',
          TIDYNOTEBOOK_PRIVACY_FILE: '/etc/notesapp/legal/privacy.md',
          TIDYNOTEBOOK_PRIVACY_VERSION: '1',
        }),
      ),
    /TIDYNOTEBOOK_TERMS_FILE: name the document by TIDYNOTEBOOK_TERMS_URL or by TIDYNOTEBOOK_TERMS_FILE, not both/,
  );
  // A file with no version names nothing that a person can accept.
  assert.throws(
    () =>
      loadServerConfig(
        environment({
          TIDYNOTEBOOK_TERMS_FILE: '/etc/notesapp/legal/terms.md',
          TIDYNOTEBOOK_PRIVACY_FILE: '/etc/notesapp/legal/privacy.md',
          TIDYNOTEBOOK_PRIVACY_VERSION: '1',
        }),
      ),
    /TIDYNOTEBOOK_TERMS_VERSION: name the terms and the privacy notice/,
  );
  // A relative path depends on the directory that the server starts in.
  assert.throws(
    () =>
      loadServerConfig(
        environment({
          TIDYNOTEBOOK_TERMS_FILE: 'legal/terms.md',
          TIDYNOTEBOOK_TERMS_VERSION: '1',
          TIDYNOTEBOOK_PRIVACY_FILE: '/etc/notesapp/legal/privacy.md',
          TIDYNOTEBOOK_PRIVACY_VERSION: '1',
        }),
      ),
    ConfigError,
  );
});

await test('a blank of the template is a word in double braces', () => {
  assert.deepEqual(
    templateBlanks(
      'Run by {{operator name}}. Write to {{contact address}} or {{operator name}}.',
    ),
    ['{{operator name}}', '{{contact address}}'],
  );
  assert.deepEqual(templateBlanks('Run by Example Ltd. {not a blank}'), []);
});

await test('a legal file is read once, and an unfinished one stops the start', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tidynotebook-legal-config-'));
  try {
    const terms = join(directory, 'terms.md');
    const privacy = join(directory, 'privacy.md');
    await writeFile(terms, '# Terms\n\nRun by Example Ltd.\n');
    await writeFile(
      privacy,
      '# Privacy notice\n\nWrite to {{contact address}}.\n',
    );
    assert.deepEqual(
      await loadLegalTexts({ legalFiles: { terms, privacy: null } }),
      { terms: '# Terms\n\nRun by Example Ltd.\n', privacy: null },
    );
    await assert.rejects(
      loadLegalTexts({ legalFiles: { terms, privacy } }),
      (error: unknown) =>
        error instanceof ConfigError &&
        error.issues.length === 1 &&
        error.issues[0] ===
          'TIDYNOTEBOOK_PRIVACY_FILE: fill each blank of the template first. The file still holds {{contact address}}.',
    );
    await writeFile(privacy, '  \n');
    await assert.rejects(
      loadLegalTexts({ legalFiles: { terms, privacy } }),
      /TIDYNOTEBOOK_PRIVACY_FILE: the file is empty/,
    );
    await writeFile(privacy, 'a'.repeat(maxLegalDocumentBytes + 1));
    await assert.rejects(
      loadLegalTexts({ legalFiles: { terms, privacy } }),
      /TIDYNOTEBOOK_PRIVACY_FILE: the file is larger than 256 KiB/,
    );
    await assert.rejects(
      loadLegalTexts({
        legalFiles: { terms: join(directory, 'missing.md'), privacy: null },
      }),
      /TIDYNOTEBOOK_TERMS_FILE: the file cannot be read/,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test('the list of every variable names each one once', () => {
  assert.equal(new Set(serverVariables).size, serverVariables.length);
  for (const name of [
    'TIDYNOTEBOOK_ORIGIN',
    'TIDYNOTEBOOK_AUTH_SECRET',
    'TIDYNOTEBOOK_AUTH_SECRET_FILE',
    'TIDYNOTEBOOK_SMTP_PASSWORD_FILE',
    ...optionalVariables,
  ])
    assert.ok(serverVariables.includes(name), name);
  // A digit is allowed, as in TIDYNOTEBOOK_S3_BUCKET.
  assert.ok(
    serverVariables.every((name) => /^TIDYNOTEBOOK_[A-Z0-9_]+$/.test(name)),
  );
});

await test('archive intake is enabled by default and can be disabled for rollout', () => {
  assert.equal(loadServerConfig(valid).archiveIntakeV2, true);
  assert.equal(
    loadServerConfig(environment({ TIDYNOTEBOOK_ARCHIVE_INTAKE_V2: 'off' }))
      .archiveIntakeV2,
    false,
  );
  assert.throws(
    () =>
      loadServerConfig(environment({ TIDYNOTEBOOK_ARCHIVE_INTAKE_V2: 'auto' })),
    /TIDYNOTEBOOK_ARCHIVE_INTAKE_V2/,
  );
});

/** The settings of an S3 compatible store, with its key pair. */
const s3: Record<string, string> = {
  TIDYNOTEBOOK_OBJECT_STORE: 's3',
  TIDYNOTEBOOK_S3_BUCKET: 'notes-uploads',
  TIDYNOTEBOOK_S3_REGION: 'auto',
  TIDYNOTEBOOK_S3_ENDPOINT: 'https://account.r2.cloudflarestorage.com',
  TIDYNOTEBOOK_S3_ACCESS_KEY_ID: 'key-identifier',
  TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY: 'secret-value',
};

await test('the object store is the directory of the server by default', () => {
  // An installation that names no store keeps every byte in
  // TIDYNOTEBOOK_STORAGE_ROOT, as it did before the record.
  const config = loadServerConfig(valid);
  assert.deepEqual(config.objectStore, { kind: 'filesystem' });
  assert.deepEqual(objectStoreSettings(config), {
    kind: 'filesystem',
    root: '/var/lib/notesapp',
  });
  assert.deepEqual(
    loadServerConfig(environment({ TIDYNOTEBOOK_OBJECT_STORE: 'filesystem' }))
      .objectStore,
    { kind: 'filesystem' },
  );
});

await test('an S3 store names its bucket, its region, its endpoint and its key pair', () => {
  const config = loadServerConfig(environment(s3));
  assert.deepEqual(config.objectStore, {
    kind: 's3',
    bucket: 'notes-uploads',
    region: 'auto',
    endpoint: 'https://account.r2.cloudflarestorage.com',
    accessKeyId: 'key-identifier',
    secretAccessKey: 'secret-value',
  });
  assert.deepEqual(objectStoreSettings(config), {
    kind: 's3',
    bucket: 'notes-uploads',
    region: 'auto',
    endpoint: 'https://account.r2.cloudflarestorage.com',
    accessKeyId: 'key-identifier',
    secretAccessKey: 'secret-value',
  });
  // AWS itself needs no endpoint.
  const aws = loadServerConfig(
    environment({ ...s3, TIDYNOTEBOOK_S3_ENDPOINT: undefined }),
  ).objectStore;
  assert.equal(aws.kind === 's3' ? aws.endpoint : 'none', null);
});

await test('an S3 store with a missing setting stops startup and names it', () => {
  assert.throws(
    () =>
      loadServerConfig(
        environment({
          ...s3,
          TIDYNOTEBOOK_S3_BUCKET: undefined,
          TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY: undefined,
        }),
      ),
    (error: unknown) =>
      error instanceof ConfigError &&
      error.issues.length === 2 &&
      error.issues.some((issue) =>
        issue.startsWith('TIDYNOTEBOOK_S3_BUCKET:'),
      ) &&
      error.issues.some(
        (issue) =>
          issue.startsWith('TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY:') &&
          issue.includes('TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY_FILE'),
      ),
  );
  assert.throws(
    () =>
      loadServerConfig(
        environment({ ...s3, TIDYNOTEBOOK_S3_BUCKET: 'No_Bucket' }),
      ),
    ConfigError,
  );
  assert.throws(
    () =>
      loadServerConfig(
        environment({ ...s3, TIDYNOTEBOOK_S3_ENDPOINT: 'ftp://store' }),
      ),
    ConfigError,
  );
  assert.throws(
    () => loadServerConfig(environment({ TIDYNOTEBOOK_OBJECT_STORE: 'gcs' })),
    ConfigError,
  );
});

await test('a setting of an S3 store beside the file store stops startup', async () => {
  // The operator meant one of the two stores, and the server cannot tell
  // which, so it names the setting instead of a silent choice.
  assert.throws(
    () =>
      loadServerConfig(
        environment({ TIDYNOTEBOOK_S3_BUCKET: 'notes-uploads' }),
      ),
    (error: unknown) =>
      error instanceof ConfigError &&
      error.issues.length === 1 &&
      /TIDYNOTEBOOK_S3_BUCKET: set TIDYNOTEBOOK_OBJECT_STORE to s3/.test(
        error.issues[0] ?? '',
      ),
  );
  // A key names the variable that the operator set, and never the key.
  const directory = await mkdtemp(join(tmpdir(), 'tidynotebook-s3-beside-'));
  try {
    const keyId = join(directory, 'id');
    await writeFile(keyId, 'key-identifier\n');
    for (const [overrides, named] of [
      [
        { TIDYNOTEBOOK_S3_ACCESS_KEY_ID: 'key-identifier' },
        'TIDYNOTEBOOK_S3_ACCESS_KEY_ID',
      ],
      [
        { TIDYNOTEBOOK_S3_ACCESS_KEY_ID_FILE: keyId },
        'TIDYNOTEBOOK_S3_ACCESS_KEY_ID_FILE',
      ],
    ] as const)
      await assert.rejects(
        async () =>
          loadServerConfig(
            await loadProtectedEnvironment({ ...valid, ...overrides }),
          ),
        (error: unknown) =>
          error instanceof ConfigError &&
          error.issues.join('\n') ===
            `${named}: set TIDYNOTEBOOK_OBJECT_STORE to s3 to use an S3 compatible store, or remove ${named}.`,
      );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/** The secrets of the server that also have a variable form. */
const environmentSecrets = [
  ['TIDYNOTEBOOK_OPERATOR_TOKEN', 'Zx9'.repeat(12)],
  ['TIDYNOTEBOOK_SETUP_CODE', 'c0de'.repeat(8)],
  ['TIDYNOTEBOOK_S3_ACCESS_KEY_ID', 'key-identifier'],
  ['TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY', 'secret-value'],
] as const;

await test('each secret of the server comes from its variable or its file, never both', async () => {
  // A platform that mounts no file sets the variable, and Compose sets the
  // file. The rules of every protected file hold for each.
  const directory = await mkdtemp(join(tmpdir(), 'tidynotebook-secret-forms-'));
  try {
    for (const [name, secret] of environmentSecrets) {
      const fileName = `${name}_FILE`;
      assert.equal(
        Object.entries(protectedFiles).some(
          ([value, file]) => value === name && file === fileName,
        ),
        true,
        name,
      );
      const file = join(directory, name);
      await writeFile(file, ` ${secret} \n`);
      // The variable form, as it is written.
      assert.equal(
        (await loadProtectedEnvironment({ [name]: secret }))[name],
        secret,
      );
      // The file form, with the space around the value removed.
      assert.equal(
        (await loadProtectedEnvironment({ [fileName]: file }))[name],
        secret,
      );
      // Both forms stop the start and name both.
      await assert.rejects(
        loadProtectedEnvironment({ [name]: secret, [fileName]: file }),
        (error: unknown) =>
          error instanceof ConfigError &&
          error.issues.join('\n') ===
            `${name}: set either ${name} or ${fileName}, not both.`,
      );
      // An empty file stops the start.
      const empty = join(directory, `${name}-empty`);
      await writeFile(empty, ' \n');
      await assert.rejects(
        loadProtectedEnvironment({ [fileName]: empty }),
        (error: unknown) =>
          error instanceof ConfigError &&
          error.issues.join('\n') ===
            `${fileName}: the protected file is empty.`,
      );
      // A file that cannot be read stops the start.
      await assert.rejects(
        loadProtectedEnvironment({ [fileName]: join(directory, 'missing') }),
        (error: unknown) =>
          error instanceof ConfigError &&
          error.issues.join('\n') ===
            `${fileName}: the protected file cannot be read.`,
      );
      // An empty value is a value that is not set, so the other form wins.
      assert.equal(
        (await loadProtectedEnvironment({ [name]: '', [fileName]: file }))[
          name
        ],
        secret,
      );
      assert.equal(
        (await loadProtectedEnvironment({ [name]: secret, [fileName]: '' }))[
          name
        ],
        secret,
      );
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test('the server never takes a file of a secret that nobody read', () => {
  // A file that loadProtectedEnvironment did not read would leave the
  // operator API or the object store off in silence.
  for (const [name] of environmentSecrets)
    assert.throws(
      () =>
        loadServerConfig(
          environment({
            ...s3,
            [name]: undefined,
            [`${name}_FILE`]: '/run/secrets/unread',
          }),
        ),
      (error: unknown) =>
        error instanceof Error &&
        !(error instanceof ConfigError) &&
        error.message.includes(`${name}_FILE`),
    );
});

await test('a new account starts active with no removal time unless the operator names one', () => {
  const plain = loadServerConfig(environment({})).accounts;
  assert.equal(plain.standing, 'active');
  assert.equal(plain.removeAfterSeconds, null);
  const locked = loadServerConfig(
    environment({
      TIDYNOTEBOOK_NEW_ACCOUNT_STANDING: 'locked',
      TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER: '30d',
    }),
  ).accounts;
  assert.equal(locked.standing, 'locked');
  assert.equal(locked.removeAfterSeconds, 30 * 24 * 60 * 60);
  // A locked account may have no removal time.
  assert.equal(
    loadServerConfig(
      environment({ TIDYNOTEBOOK_NEW_ACCOUNT_STANDING: 'locked' }),
    ).accounts.removeAfterSeconds,
    null,
  );
});

await test('a removal time needs a locked new account and a count of days', () => {
  for (const overrides of [
    { TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER: '30d' },
    {
      TIDYNOTEBOOK_NEW_ACCOUNT_STANDING: 'active',
      TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER: '30d',
    },
    {
      TIDYNOTEBOOK_NEW_ACCOUNT_STANDING: 'locked',
      TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER: '30',
    },
    {
      TIDYNOTEBOOK_NEW_ACCOUNT_STANDING: 'locked',
      TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER: '0d',
    },
    {
      TIDYNOTEBOOK_NEW_ACCOUNT_STANDING: 'locked',
      TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER: '3651d',
    },
    { TIDYNOTEBOOK_NEW_ACCOUNT_STANDING: 'paused' },
  ])
    assert.throws(
      () => loadServerConfig(environment(overrides)),
      (error: unknown) =>
        error instanceof ConfigError &&
        error.issues.some((issue) =>
          issue.includes('TIDYNOTEBOOK_NEW_ACCOUNT_'),
        ),
      JSON.stringify(overrides),
    );
});

/** An operator secret that the server takes. */
const operatorSecret = 'Zx9'.repeat(12);

await test('the account portal is a full address that a path can follow', () => {
  assert.equal(loadServerConfig(environment({})).accountPortal, null);
  assert.equal(
    loadServerConfig(
      environment({
        TIDYNOTEBOOK_ACCOUNT_PORTAL_URL: 'https://billing.example.test/portal/',
        TIDYNOTEBOOK_OPERATOR_TOKEN: operatorSecret,
      }),
    ).accountPortal,
    'https://billing.example.test/portal',
  );
  for (const value of [
    'billing.example.test',
    'ftp://billing.example.test',
    'https://billing.example.test/?plan=pro',
    'https://billing.example.test/#top',
    'https://user:secret@billing.example.test',
  ])
    assert.throws(
      () =>
        loadServerConfig(
          environment({ TIDYNOTEBOOK_ACCOUNT_PORTAL_URL: value }),
        ),
      (error: unknown) =>
        error instanceof ConfigError &&
        error.issues.every(
          (issue) =>
            issue.startsWith('TIDYNOTEBOOK_ACCOUNT_PORTAL_URL') &&
            !issue.includes('secret'),
        ),
      value,
    );
});

await test('an account portal needs the operator API to redeem its handoff', () => {
  // The portal gives each handoff token back to the operator API. With no
  // operator token the API is off, so no portal could unlock an account.
  assert.throws(
    () =>
      loadServerConfig(
        environment({
          TIDYNOTEBOOK_ACCOUNT_PORTAL_URL: 'https://billing.example.test',
        }),
      ),
    (error: unknown) =>
      error instanceof ConfigError &&
      error.issues.length === 1 &&
      error.issues.every(
        (issue) =>
          issue.startsWith('TIDYNOTEBOOK_ACCOUNT_PORTAL_URL') &&
          issue.includes('TIDYNOTEBOOK_OPERATOR_TOKEN or') &&
          issue.includes('TIDYNOTEBOOK_OPERATOR_TOKEN_FILE'),
      ),
  );
  // The operator API alone stays allowed: a service can set the controls
  // with no portal.
  const alone = loadServerConfig(
    environment({ TIDYNOTEBOOK_OPERATOR_TOKEN: operatorSecret }),
  );
  assert.equal(alone.accountPortal, null);
  assert.equal(alone.operatorToken, operatorSecret);
});

await test('a setup code is off unless the environment names one', () => {
  // A hosted installation names no setup code, so its first-run setup does
  // not change.
  assert.equal(loadServerConfig(valid).setupCode, null);
  const code = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  assert.equal(
    loadServerConfig(environment({ TIDYNOTEBOOK_SETUP_CODE: code })).setupCode,
    code,
  );
  for (const refused of ['short', 'has a space 0123456789', 'x'.repeat(257)])
    assert.throws(
      () => loadServerConfig(environment({ TIDYNOTEBOOK_SETUP_CODE: refused })),
      (error: unknown) =>
        error instanceof ConfigError &&
        error.issues.some((issue) =>
          issue.startsWith('TIDYNOTEBOOK_SETUP_CODE: the setup code must have'),
        ) &&
        !error.issues.join('\n').includes(refused),
    );
});

/** A mail server and both legal documents, as the environment names them. */
const openParts = {
  TIDYNOTEBOOK_SMTP_URL: 'smtps://mail.invalid',
  TIDYNOTEBOOK_MAIL_FROM: 'Notes <no-reply@example.test>',
  TIDYNOTEBOOK_TERMS_URL: 'https://example.test/terms',
  TIDYNOTEBOOK_TERMS_VERSION: '1',
  TIDYNOTEBOOK_PRIVACY_URL: 'https://example.test/privacy',
  TIDYNOTEBOOK_PRIVACY_VERSION: '1',
};

await test('the environment can name the registration policy', () => {
  assert.equal(loadServerConfig(environment({})).registrationPolicy, null);
  assert.equal(
    loadServerConfig(
      environment({ TIDYNOTEBOOK_REGISTRATION_POLICY: 'invitation' }),
    ).registrationPolicy,
    'invitation',
  );
  assert.equal(
    loadServerConfig(
      environment({ TIDYNOTEBOOK_REGISTRATION_POLICY: 'open', ...openParts }),
    ).registrationPolicy,
    'open',
  );
  assert.throws(
    () =>
      loadServerConfig(
        environment({ TIDYNOTEBOOK_REGISTRATION_POLICY: 'approval-secret' }),
      ),
    (error: unknown) =>
      error instanceof ConfigError &&
      error.issues.every(
        (issue) =>
          issue.includes('TIDYNOTEBOOK_REGISTRATION_POLICY') &&
          !issue.includes('approval-secret'),
      ),
  );
});

await test('the open policy of the environment needs its mail and both documents', () => {
  const { TIDYNOTEBOOK_SMTP_URL, TIDYNOTEBOOK_MAIL_FROM, ...documents } =
    openParts;
  const mail = { TIDYNOTEBOOK_SMTP_URL, TIDYNOTEBOOK_MAIL_FROM };
  for (const [parts, names] of [
    [documents, ['TIDYNOTEBOOK_SMTP_']],
    [mail, ['TIDYNOTEBOOK_TERMS_']],
    [{}, ['TIDYNOTEBOOK_SMTP_', 'TIDYNOTEBOOK_TERMS_']],
  ] as const)
    assert.throws(
      () =>
        loadServerConfig(
          environment({ TIDYNOTEBOOK_REGISTRATION_POLICY: 'open', ...parts }),
        ),
      (error: unknown) =>
        error instanceof ConfigError &&
        error.issues.length === names.length &&
        error.issues.every(
          (issue, index) =>
            issue.startsWith('TIDYNOTEBOOK_REGISTRATION_POLICY: ') &&
            issue.includes(names[index] ?? '') &&
            !issue.includes('mail.invalid') &&
            !issue.includes('example.test'),
        ),
      JSON.stringify(names),
    );
  // A transport and documents that the application stores do not count:
  // the configuration cannot read them, and the application could remove
  // them while the environment keeps the policy open.
  assert.throws(() =>
    loadServerConfig(environment({ TIDYNOTEBOOK_REGISTRATION_POLICY: 'open' })),
  );
});

await test('the operator token comes from its variable or its file, whole and long enough', async () => {
  assert.equal(loadServerConfig(environment({})).operatorToken, null);
  const directory = await mkdtemp(join(tmpdir(), 'tidynotebook-operator-'));
  try {
    const file = join(directory, 'operator_token');
    await writeFile(file, `${operatorSecret}\n`);
    const fromFile = async (): Promise<string | null> =>
      loadServerConfig(
        await loadProtectedEnvironment(
          environment({ TIDYNOTEBOOK_OPERATOR_TOKEN_FILE: file }),
        ),
      ).operatorToken;
    assert.equal(await fromFile(), operatorSecret);
    assert.equal(
      loadServerConfig(
        environment({ TIDYNOTEBOOK_OPERATOR_TOKEN: operatorSecret }),
      ).operatorToken,
      operatorSecret,
    );
    // Each refusal names the form that the operator set, and never the
    // secret.
    for (const text of [
      'short',
      `${'a'.repeat(20)} ${'b'.repeat(20)}`,
      'z'.repeat(513),
    ]) {
      await writeFile(file, text);
      await assert.rejects(fromFile, (error: unknown) =>
        refusedAs(error, 'TIDYNOTEBOOK_OPERATOR_TOKEN_FILE', text),
      );
      assert.throws(
        () =>
          loadServerConfig(environment({ TIDYNOTEBOOK_OPERATOR_TOKEN: text })),
        (error: unknown) =>
          refusedAs(error, 'TIDYNOTEBOOK_OPERATOR_TOKEN', text),
      );
    }
    await assert.rejects(
      loadProtectedEnvironment(
        environment({
          TIDYNOTEBOOK_OPERATOR_TOKEN_FILE: join(directory, 'missing'),
        }),
      ),
      ConfigError,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/** Whether a refusal names exactly one variable and never the value. */
function refusedAs(error: unknown, variable: string, value: string): boolean {
  return (
    error instanceof ConfigError &&
    error.issues.length === 1 &&
    error.issues.every(
      (issue) => issue.startsWith(`${variable}: `) && !issue.includes(value),
    )
  );
}

await test('with no cap of a month the installation caps nothing', () => {
  assert.deepEqual(loadServerConfig(environment({})).usageCaps, {
    publishedTransferBytes: null,
    downloadBytes: null,
    objectWrites: null,
    objectReads: null,
  });
  // An empty value in a Compose file is no cap.
  assert.equal(
    loadServerConfig(environment({ TIDYNOTEBOOK_OBJECT_WRITE_CAP: '' }))
      .usageCaps.objectWrites,
    null,
  );
});

await test('each cap of a month reads a whole count above zero', () => {
  assert.deepEqual(
    loadServerConfig(
      environment({
        TIDYNOTEBOOK_PUBLISHED_TRANSFER_CAP_BYTES: '50000000000',
        TIDYNOTEBOOK_DOWNLOAD_CAP_BYTES: '9007199254740991',
        TIDYNOTEBOOK_OBJECT_WRITE_CAP: '1000000',
        TIDYNOTEBOOK_OBJECT_READ_CAP: '10000000',
      }),
    ).usageCaps,
    {
      publishedTransferBytes: 50_000_000_000,
      downloadBytes: 9_007_199_254_740_991,
      objectWrites: 1_000_000,
      objectReads: 10_000_000,
    },
  );
  for (const [name, value] of [
    ['TIDYNOTEBOOK_PUBLISHED_TRANSFER_CAP_BYTES', '0'],
    ['TIDYNOTEBOOK_DOWNLOAD_CAP_BYTES', '9007199254740992'],
    ['TIDYNOTEBOOK_OBJECT_WRITE_CAP', '-1'],
    ['TIDYNOTEBOOK_OBJECT_READ_CAP', '1e6'],
    ['TIDYNOTEBOOK_OBJECT_READ_CAP', '12345678901234567'],
  ] as const)
    assert.throws(
      () => loadServerConfig(environment({ [name]: value })),
      (error: unknown) =>
        error instanceof ConfigError &&
        error.issues.some((issue) => issue.includes(name)),
      `${name}=${value}`,
    );
});

await test('MCP authorization is opt-in and its setting is one origin', () => {
  assert.equal(loadServerConfig(valid).mcpOrigin, null);
  assert.equal(
    loadServerConfig(environment({ TIDYNOTEBOOK_MCP_ORIGIN: '' })).mcpOrigin,
    null,
  );
  assert.equal(
    loadServerConfig(
      environment({ TIDYNOTEBOOK_MCP_ORIGIN: 'https://mcp.example/' }),
    ).mcpOrigin,
    'https://mcp.example',
  );
  for (const origin of [
    'https://mcp.example/mcp',
    'https://mcp.example?x=1',
    'ftp://mcp.example',
    'https://user:pass@mcp.example',
  ])
    assert.throws(
      () => loadServerConfig(environment({ TIDYNOTEBOOK_MCP_ORIGIN: origin })),
      ConfigError,
    );
});

await test('MCP accepts the application origin and excludes the published host', () => {
  const origins = {
    TIDYNOTEBOOK_ORIGIN: 'https://notes.example',
    TIDYNOTEBOOK_PUBLISHED_ORIGIN: 'https://read.example',
  };
  const same = loadServerConfig(
    environment({
      ...origins,
      TIDYNOTEBOOK_MCP_ORIGIN: origins.TIDYNOTEBOOK_ORIGIN,
    }),
  );
  assert.equal(same.mcpOrigin, same.origin);
  for (const origin of ['https://read.example', 'https://read.example:8443'])
    assert.throws(
      () =>
        loadServerConfig(
          environment({ ...origins, TIDYNOTEBOOK_MCP_ORIGIN: origin }),
        ),
      (error: unknown) =>
        error instanceof ConfigError &&
        error.issues.some(
          (issue) =>
            issue.includes('TIDYNOTEBOOK_MCP_ORIGIN') &&
            issue.includes('published host'),
        ),
    );
});

await test('the email support URL is optional and must be safe to open', () => {
  assert.equal(loadServerConfig(valid).mailSupportUrl, null);
  assert.equal(
    loadServerConfig(environment({ TIDYNOTEBOOK_MAIL_SUPPORT_URL: '' }))
      .mailSupportUrl,
    null,
  );
  const url = 'https://support.example.test/help?topic=account&from=email';
  assert.equal(
    loadServerConfig(environment({ TIDYNOTEBOOK_MAIL_SUPPORT_URL: url }))
      .mailSupportUrl,
    url,
  );
  for (const invalid of [
    'javascript:alert(1)',
    'data:text/html,test',
    'not a URL',
    'https://user:password@example.test/',
  ]) {
    assert.throws(
      () =>
        loadServerConfig(
          environment({ TIDYNOTEBOOK_MAIL_SUPPORT_URL: invalid }),
        ),
      /TIDYNOTEBOOK_MAIL_SUPPORT_URL/,
    );
  }
});

await test('timed registration accepts an active trial with the original day-30 deadline', () => {
  const config = loadServerConfig(
    environment({
      TIDYNOTEBOOK_NEW_ACCOUNT_TRIAL_SECONDS: '1209600',
      TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER: '30d',
    }),
  );
  assert.equal(config.accounts.trialSeconds, 1209600);
  assert.equal(config.accounts.removeAfterSeconds, 30 * 86400);
  assert.equal(loadServerConfig(environment({})).accounts.trialSeconds, null);
  for (const extra of [
    { TIDYNOTEBOOK_NEW_ACCOUNT_TRIAL_SECONDS: '0' },
    { TIDYNOTEBOOK_NEW_ACCOUNT_TRIAL_SECONDS: '1.5' },
    { TIDYNOTEBOOK_NEW_ACCOUNT_TRIAL_SECONDS: '315360001' },
    {
      TIDYNOTEBOOK_NEW_ACCOUNT_TRIAL_SECONDS: '1209600',
      TIDYNOTEBOOK_NEW_ACCOUNT_STANDING: 'locked',
    },
    {
      TIDYNOTEBOOK_NEW_ACCOUNT_TRIAL_SECONDS: '1209600',
      TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER: '14d',
    },
  ])
    assert.throws(() => loadServerConfig(environment(extra)), ConfigError);
});

await test('new member controls are optional installation settings with bounded limits', () => {
  const defaults = loadServerConfig(environment({})).accounts;
  assert.equal(defaults.textLimitBytes, null);
  assert.equal(defaults.publishedTransferLimitBytes, null);
  assert.equal(defaults.downloadLimitBytes, null);
  assert.deepEqual(defaults.features, { teams: true, collaboration: true });
  const standard = loadServerConfig(
    environment({
      TIDYNOTEBOOK_ACCOUNT_LIMIT_BYTES: '10000000000',
      TIDYNOTEBOOK_NEW_ACCOUNT_TEXT_LIMIT_BYTES: '2000000000',
      TIDYNOTEBOOK_NEW_ACCOUNT_PUBLISHED_TRANSFER_LIMIT_BYTES: '10000000000',
      TIDYNOTEBOOK_NEW_ACCOUNT_DOWNLOAD_LIMIT_BYTES: '20000000000',
      TIDYNOTEBOOK_NEW_ACCOUNT_TEAMS: 'false',
      TIDYNOTEBOOK_NEW_ACCOUNT_COLLABORATION: 'false',
    }),
  ).accounts;
  assert.equal(standard.limitBytes, 10000000000n);
  assert.equal(standard.textLimitBytes, 2000000000n);
  assert.equal(standard.publishedTransferLimitBytes, 10000000000n);
  assert.equal(standard.downloadLimitBytes, 20000000000n);
  assert.deepEqual(standard.features, { teams: false, collaboration: false });
  for (const value of ['0', '-1', '1.5', '9007199254740992']) {
    assert.throws(
      () =>
        loadServerConfig(
          environment({ TIDYNOTEBOOK_NEW_ACCOUNT_TEXT_LIMIT_BYTES: value }),
        ),
      ConfigError,
    );
  }
  assert.throws(
    () =>
      loadServerConfig(
        environment({ TIDYNOTEBOOK_NEW_ACCOUNT_TEAMS: 'disabled' }),
      ),
    ConfigError,
  );
});

await test('hosted plan display requires a portal and defaults to off', () => {
  assert.equal(loadServerConfig(valid).hostedPlanDisplay, false);
  assert.throws(
    () =>
      loadServerConfig({
        ...valid,
        TIDYNOTEBOOK_HOSTED_PLAN_DISPLAY: 'true',
      }),
    /hosted plan display needs TIDYNOTEBOOK_ACCOUNT_PORTAL_URL/,
  );
});
await test('archive inactivity cleanup requires its own rollout setting', () => {
  assert.equal(loadServerConfig(valid).archiveInactivityCleanup, false);
  assert.equal(
    loadServerConfig(environment({ TIDYNOTEBOOK_ARCHIVE_INTAKE_V2: 'on' }))
      .archiveInactivityCleanup,
    false,
  );
  assert.equal(
    loadServerConfig(
      environment({ TIDYNOTEBOOK_ARCHIVE_INACTIVITY_CLEANUP: 'on' }),
    ).archiveInactivityCleanup,
    true,
  );
  assert.throws(
    () =>
      loadServerConfig(
        environment({ TIDYNOTEBOOK_ARCHIVE_INACTIVITY_CLEANUP: 'auto' }),
      ),
    /TIDYNOTEBOOK_ARCHIVE_INACTIVITY_CLEANUP/,
  );
});
