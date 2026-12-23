/**
 * The entry point preloads the Sentry adapter and applies the source maps only
 * when a DSN is set, so an installation without one never loads the SDK. A
 * stand-in server reports the options that Node received.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { root } from '../workspace.mjs';

/** @param {string | undefined} dsn */
function serve(dsn) {
  const appRoot = mkdtempSync(join(tmpdir(), 'tidynotebook-entrypoint-'));
  try {
    mkdirSync(join(appRoot, 'server/dist/telemetry'), { recursive: true });
    writeFileSync(
      join(appRoot, 'server/dist/telemetry/instrument.js'),
      'globalThis.adapterLoaded = true;\n',
    );
    writeFileSync(
      join(appRoot, 'server/dist/main.js'),
      'process.stdout.write(`${globalThis.adapterLoaded ? "adapter" : "plain"}${process.sourceMapsEnabled ? " with source maps" : ""}`);\n',
    );
    /** @type {Record<string, string | undefined>} */
    const environment = {
      PATH: process.env.PATH,
      TIDYNOTEBOOK_APP_ROOT: appRoot,
    };
    if (dsn !== undefined) environment.TIDYNOTEBOOK_SENTRY_DSN = dsn;
    const result = spawnSync(
      'sh',
      [join(root, 'docker/entrypoint.sh'), 'serve'],
      { env: environment, encoding: 'utf8', timeout: 10_000 },
    );
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  } finally {
    rmSync(appRoot, { recursive: true, force: true });
  }
}

await test('serve without a DSN starts the server without the adapter', () => {
  assert.equal(serve(undefined), 'plain');
  assert.equal(serve(''), 'plain');
});

await test('serve with a DSN preloads the adapter and applies the source maps', () => {
  assert.equal(
    serve('https://public@o1.ingest.de.sentry.io/42'),
    'adapter with source maps',
  );
});

await test('serve as the first process of a container starts the server under tini', () => {
  // A test process is never the first process, so this reads the text.
  assert.match(
    readFileSync(join(root, 'docker/entrypoint.sh'), 'utf8'),
    /if \[ "\$\$" -eq 1 \]; then\n\s+set -- tini -- "\$@"\n\s+fi\n\s+exec "\$@" /,
  );
  assert.match(
    readFileSync(join(root, 'Dockerfile'), 'utf8'),
    /apt-get install [^\n]*\btini\b/,
  );
});
