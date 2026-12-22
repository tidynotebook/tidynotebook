import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { record, root } from '../workspace.mjs';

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
