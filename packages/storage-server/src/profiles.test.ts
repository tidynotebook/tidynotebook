import assert from 'node:assert/strict';
import test from 'node:test';
import {
  databaseName,
  migrationSecrets,
  migrationVariables,
  developmentPasswords,
  readDeploySecrets,
  readMigrationSecret,
  requireDeployProfile,
  withCredentials,
} from './profiles.ts';

await test('databaseName: reads the selected database', () => {
  assert.equal(
    databaseName('postgres://user:secret@127.0.0.1:5432/notesapp'),
    'notesapp',
  );
});

await test('databaseName: decodes an escaped name', () => {
  assert.equal(
    databaseName('postgresql://host/notesapp%5Fabc'),
    'notesapp_abc',
  );
});

await test('databaseName: rejects another scheme', () => {
  assert.throws(() => databaseName('mysql://host/notesapp'), /scheme/);
});

await test('databaseName: rejects a URL without a database', () => {
  assert.throws(() => databaseName('postgres://host'), /names no database/);
});

await test('databaseName: rejects a value that is not a URL', () => {
  assert.throws(() => databaseName('not a url'), /not a valid URL/);
});

await test('requireDeployProfile: accepts the two forms and the separator', () => {
  requireDeployProfile(['--profile', 'deploy']);
  requireDeployProfile(['--profile=deploy']);
  requireDeployProfile(['--', '--profile', 'deploy']);
});

await test('requireDeployProfile: requires the deploy profile', () => {
  for (const argv of [[], ['--profile'], ['--profile', 'test']])
    assert.throws(() => requireDeployProfile(argv), /--profile deploy/);
});

await test('requireDeployProfile: rejects an unknown argument', () => {
  assert.throws(() => requireDeployProfile(['--force']), /unknown argument/);
});

await test('connection URL helpers: replaces the credentials', () => {
  const url = withCredentials(
    'postgres://notesapp_migrate:one@127.0.0.1:5432/notesapp',
    'notesapp_app',
    'two:three@four',
  );
  const parsed = new URL(url);
  assert.equal(decodeURIComponent(parsed.username), 'notesapp_app');
  assert.equal(decodeURIComponent(parsed.password), 'two:three@four');
  assert.equal(databaseName(url), 'notesapp');
});

/** A reader of files that knows a fixed set of paths. */
function filesOf(
  files: Readonly<Record<string, string>>,
): (path: string) => Promise<string> {
  return (path) => {
    const text = files[path];
    return text === undefined
      ? Promise.reject(new Error(`ENOENT: no such file, open '${path}'`))
      : Promise.resolve(text);
  };
}

await test('migration secrets: each comes from its variable or its file', async () => {
  // Record 0207: a platform that mounts no file sets the variable, and
  // Compose mounts the file.
  for (const name of migrationSecrets) {
    const fileName = `${name}_FILE`;
    const read = filesOf({ '/run/secrets/one': ' value-from-file \n' });
    assert.equal(
      await readMigrationSecret({ [name]: ' as written ' }, name, read),
      ' as written ',
    );
    assert.equal(
      await readMigrationSecret({ [fileName]: '/run/secrets/one' }, name, read),
      'value-from-file',
    );
    // An empty value is a value that is not set.
    assert.equal(
      await readMigrationSecret(
        { [name]: '', [fileName]: '/run/secrets/one' },
        name,
        read,
      ),
      'value-from-file',
    );
  }
});

await test('migration secrets: both forms, no form, and a bad file stop the command', async () => {
  const read = filesOf({
    '/run/secrets/one': 'value-from-file',
    '/run/secrets/empty': ' \n',
  });
  for (const name of migrationSecrets) {
    const fileName = `${name}_FILE`;
    const refusals: readonly (readonly [Record<string, string>, string])[] = [
      [
        { [name]: 'secret-value', [fileName]: '/run/secrets/one' },
        `Tidy Notebook: set either ${name} or ${fileName}, not both.`,
      ],
      [{}, `Tidy Notebook: set ${name} or ${fileName}.`],
      [
        { [name]: '', [fileName]: '' },
        `Tidy Notebook: set ${name} or ${fileName}.`,
      ],
      [
        { [fileName]: '/run/secrets/empty' },
        `Tidy Notebook: ${fileName}: the file is empty.`,
      ],
      [
        { [fileName]: '/run/secrets/missing' },
        `Tidy Notebook: ${fileName}: the file cannot be read.`,
      ],
    ];
    for (const [environment, message] of refusals)
      await assert.rejects(
        readMigrationSecret(environment, name, read),
        (error: unknown) =>
          error instanceof Error &&
          error.message === message &&
          !error.message.includes('secret-value'),
        `${name} ${JSON.stringify(environment)}`,
      );
  }
});

await test('migration secrets: the deploy profile refuses each development password', async () => {
  const own = {
    TIDYNOTEBOOK_MIGRATION_DATABASE_URL: 'postgres://migrate:own@db/notesapp',
    TIDYNOTEBOOK_RUNTIME_PASSWORD: 'runtime-password',
    TIDYNOTEBOOK_AUTH_PASSWORD: 'identity-password',
  };
  for (const change of [
    {
      TIDYNOTEBOOK_MIGRATION_DATABASE_URL: `postgres://migrate:${developmentPasswords.migration}@db/notesapp`,
    },
    { TIDYNOTEBOOK_RUNTIME_PASSWORD: developmentPasswords.runtime },
    { TIDYNOTEBOOK_AUTH_PASSWORD: developmentPasswords.identity },
  ])
    await assert.rejects(
      readDeploySecrets({ ...own, ...change }, filesOf({})),
      /refuses the public development passwords/,
    );
});

await test('migration secrets: the deploy profile reads the names of the image', async () => {
  // The runtime address of a container that migrates and serves is never
  // the migration address, so the profile reads no setting of the server.
  const secrets = await readDeploySecrets(
    {
      TIDYNOTEBOOK_DATABASE_URL: 'postgres://runtime@db/notesapp',
      TIDYNOTEBOOK_DATABASE_URL_FILE: '/run/secrets/runtime_database_url',
      TIDYNOTEBOOK_MIGRATION_DATABASE_URL: 'postgres://migrate@db/notesapp',
      TIDYNOTEBOOK_RUNTIME_PASSWORD_FILE: '/run/secrets/runtime',
      TIDYNOTEBOOK_AUTH_PASSWORD: 'identity-password',
    },
    filesOf({ '/run/secrets/runtime': 'runtime-password\n' }),
  );
  assert.deepEqual(secrets, {
    databaseUrl: 'postgres://migrate@db/notesapp',
    runtimePassword: 'runtime-password',
    authPassword: 'identity-password',
  });
  assert.deepEqual(migrationVariables, [
    'TIDYNOTEBOOK_MIGRATION_DATABASE_URL',
    'TIDYNOTEBOOK_MIGRATION_DATABASE_URL_FILE',
    'TIDYNOTEBOOK_RUNTIME_PASSWORD',
    'TIDYNOTEBOOK_RUNTIME_PASSWORD_FILE',
    'TIDYNOTEBOOK_AUTH_PASSWORD',
    'TIDYNOTEBOOK_AUTH_PASSWORD_FILE',
  ]);
});
