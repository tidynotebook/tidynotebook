/**
 * The entry point of the image adopts the old NOTESAPP_ names before the
 * server starts, and applies the image defaults after that, so an old name
 * that an installation sets wins over a default and loses to its new name.
 * A stand-in server prints the settings that it received.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { root } from '../workspace.mjs';

/**
 * @param {Record<string, string>} settings
 * @returns {Record<string, string | null>}
 */
function serve(settings) {
  const appRoot = mkdtempSync(join(tmpdir(), 'tidynotebook-legacy-env-'));
  try {
    mkdirSync(join(appRoot, 'server/dist'), { recursive: true });
    writeFileSync(
      join(appRoot, 'server/dist/main.js'),
      `const names = ['TIDYNOTEBOOK_HOST', 'TIDYNOTEBOOK_PORT', 'TIDYNOTEBOOK_STORAGE_ROOT', 'TIDYNOTEBOOK_ORIGIN', 'TIDYNOTEBOOK_LOG_LEVEL'];
process.stdout.write(JSON.stringify(Object.fromEntries(names.map((name) => [name, process.env[name] ?? null]))));\n`,
    );
    const result = spawnSync(
      'sh',
      [join(root, 'docker/entrypoint.sh'), 'serve'],
      {
        env: {
          PATH: process.env.PATH,
          TIDYNOTEBOOK_APP_ROOT: appRoot,
          ...settings,
        },
        encoding: 'utf8',
        timeout: 10_000,
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    return JSON.parse(result.stdout);
  } finally {
    rmSync(appRoot, { recursive: true, force: true });
  }
}

await test('an old name still works', () => {
  const settings = serve({
    NOTESAPP_HOST: '::',
    NOTESAPP_ORIGIN: 'https://notes.example.com',
  });
  assert.equal(settings.TIDYNOTEBOOK_HOST, '::');
  assert.equal(settings.TIDYNOTEBOOK_ORIGIN, 'https://notes.example.com');
});

await test('the new name wins over the old name', () => {
  const settings = serve({
    NOTESAPP_PORT: '4000',
    TIDYNOTEBOOK_PORT: '3000',
    NOTESAPP_LOG_LEVEL: 'debug',
    TIDYNOTEBOOK_LOG_LEVEL: '',
  });
  assert.equal(settings.TIDYNOTEBOOK_PORT, '3000');
  assert.equal(settings.TIDYNOTEBOOK_LOG_LEVEL, '');
});

await test('the image defaults apply when neither name is set', () => {
  assert.deepEqual(serve({}), {
    TIDYNOTEBOOK_HOST: '0.0.0.0',
    TIDYNOTEBOOK_PORT: '3000',
    TIDYNOTEBOOK_STORAGE_ROOT: '/var/lib/notesapp',
    TIDYNOTEBOOK_ORIGIN: null,
    TIDYNOTEBOOK_LOG_LEVEL: null,
  });
});

await test('a value with spaces and quotes reaches the new name unchanged', () => {
  const value = `a "b" 'c' $d \`e\``;
  assert.equal(serve({ NOTESAPP_ORIGIN: value }).TIDYNOTEBOOK_ORIGIN, value);
});
