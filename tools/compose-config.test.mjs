import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { record, root } from './workspace.mjs';

/** A Compose check must not take installation settings from the caller. */
function cleanEnvironment() {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !/^(TIDYNOTEBOOK_|POSTGRES_|COMPOSE_)/.test(name),
    ),
  );
}

/** Check the configuration only. Never start a container or remove data.
 * @param {string} directory @param {string[]} files */
function composeConfig(directory, files) {
  const result = spawnSync(
    'docker',
    [
      'compose',
      '--project-directory',
      directory,
      ...files.flatMap((file) => ['-f', file]),
      'config',
      '--format',
      'json',
    ],
    {
      cwd: directory,
      env: cleanEnvironment(),
      encoding: 'utf8',
      timeout: 60_000,
    },
  );
  assert.equal(result.status, 0, result.stderr);
  return record(JSON.parse(result.stdout));
}

/** @param {import('node:test').TestContext} t */
async function emptyDirectory(t) {
  await mkdir(join(root, '.tooling'), { recursive: true });
  const directory = await mkdtemp(join(root, '.tooling/compose-config-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

await test('the self-hosting Compose file starts with no setting and keeps data next to it', async (t) => {
  const directory = await emptyDirectory(t);
  const config = composeConfig(directory, [join(root, 'deploy/compose.yaml')]);
  const services = record(config.services);
  assert.deepEqual(Object.keys(services).sort(), ['app', 'init', 'postgres']);
  for (const value of Object.values(services)) {
    const service = record(value);
    assert.equal(service.build, undefined);
    assert.match(
      String(service.image),
      /(?::\d+\.\d+\.\d+|@sha256:[a-f0-9]{64})$/,
    );
    assert.ok(Array.isArray(service.volumes));
    for (const volume of service.volumes.map(record)) {
      assert.equal(volume.type, 'bind');
      assert.ok(String(volume.source).startsWith(`${directory}/data/`));
    }
  }
  const app = record(services.app);
  assert.equal(
    record(app.environment).TIDYNOTEBOOK_ORIGIN,
    'http://localhost:3000',
  );
  assert.ok(Array.isArray(app.ports));
  // The setup code guards the first account, so the port is open on every
  // interface.
  assert.equal(record(app.ports[0]).host_ip, '0.0.0.0');
  assert.equal(
    record(app.environment).TIDYNOTEBOOK_SETUP_CODE_FILE,
    '/secrets/setup_code',
  );
  assert.deepEqual(
    record(record(app.depends_on).init).condition,
    'service_completed_successfully',
  );
});

await test('local Docker uses the production application with disposable data', async (t) => {
  const directory = await emptyDirectory(t);
  const secrets = join(directory, 'secrets');
  await mkdir(secrets);
  for (const name of [
    'postgres_password',
    'migration_database_url',
    'runtime_database_password',
    'auth_database_password',
    'runtime_database_url',
    'auth_database_url',
    'auth_secret',
  ])
    await writeFile(join(secrets, name), 'test\n', { mode: 0o600 });
  await writeFile(
    join(directory, '.env'),
    [
      'TIDYNOTEBOOK_ORIGIN=http://127.0.0.1:3000',
      `TIDYNOTEBOOK_DATABASE_DIR=${directory}/postgres`,
      `TIDYNOTEBOOK_STORAGE_DIR=${directory}/storage`,
      `TIDYNOTEBOOK_SECRETS_DIR=${secrets}`,
      '',
    ].join('\n'),
    { mode: 0o600 },
  );
  const main = join(root, 'docker-compose.yml');
  const production = record(composeConfig(directory, [main]).services);
  const local = record(
    composeConfig(directory, [main, join(root, 'compose.local.yaml')]).services,
  );
  for (const name of ['app', 'postgres']) {
    const deployed = record(production[name]);
    const temporary = record(local[name]);
    assert.equal(temporary.image, deployed.image);
    assert.deepEqual(temporary.environment, deployed.environment);
    assert.deepEqual(temporary.healthcheck, deployed.healthcheck);
    assert.equal(temporary.restart, 'no');
    assert.ok(Array.isArray(temporary.volumes));
    assert.equal(temporary.volumes.length, 1);
    assert.equal(record(temporary.volumes[0]).type, 'volume');
  }
});
