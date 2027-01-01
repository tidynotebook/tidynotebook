import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildProblem,
  fileProblem,
  outcome,
  pageVersion,
  serverVersion,
} from './platform-versions.mjs';

await test('the version of the live app comes from its document', () => {
  assert.equal(
    pageVersion(
      '<!doctype html>\n<html\n  lang="en"\n  data-version="0.39.0+f42ca30f"\n  data-commit="x"\n>',
    ),
    '0.39.0+f42ca30f',
  );
  assert.equal(pageVersion('<html lang="en"><p data-version="1">'), null);
});

await test('the version of the live MCP server comes from both answer forms', () => {
  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    result: {
      serverInfo: { version: '0.39.0+f42ca30f' },
    },
  });
  assert.equal(serverVersion(body), '0.39.0+f42ca30f');
  assert.equal(
    serverVersion(`event: message\ndata: ${body}\n\n`),
    '0.39.0+f42ca30f',
  );
});

const release = '0.39.0+f42ca30f';

await test('a live server passes only with the build of the release', () => {
  assert.equal(buildProblem(release, '0.39.0'), null);
  assert.equal(buildProblem(release, '0.39.0', release), null);
  for (const other of [
    '0.39.0',
    '0.39.0+junk',
    '0.39.0+main.f42ca30f',
    '0.38.40+f42ca30f',
    'development',
    'unknown',
  ])
    assert.notEqual(buildProblem(other, '0.39.0'), null, other);
  assert.match(
    buildProblem(release, '0.39.0', '0.39.0+00000000') ?? '',
    /not the same build/,
  );
});

await test('a file passes only with each of its numbers', () => {
  assert.equal(fileProblem(['0.39.0', '0.39.0'], 2, '0.39.0'), null);
  assert.equal(fileProblem(['0.39.0'], 2, '0.39.0'), '1 of 2 places');
  assert.notEqual(fileProblem(['0.39.0', '0.38.40'], 2, '0.39.0'), null);
});

await test('a place with no version or with a problem does not pass', async () => {
  for (const missing of [null, ''])
    assert.deepEqual(
      await outcome(
        () => missing,
        () => null,
      ),
      {
        text: 'no version',
        same: false,
      },
    );
  assert.deepEqual(
    await outcome(
      () => release,
      () => null,
    ),
    {
      text: release,
      same: true,
    },
  );
  assert.deepEqual(
    await outcome(
      () => '0.1.0',
      () => 'old',
    ),
    {
      text: '0.1.0 (old)',
      same: false,
    },
  );
});

await test('a place that does not answer shows the reason and does not pass', async () => {
  const cause = Object.assign(new Error('refused'), { code: 'ECONNREFUSED' });
  const read = () => Promise.reject(new TypeError('fetch failed', { cause }));
  assert.deepEqual(await outcome(read, () => null), {
    text: 'not read: fetch failed (ECONNREFUSED)',
    same: false,
  });
});

await test('an option in the place of an address is refused', () => {
  const script = fileURLToPath(
    new URL('./platform-versions.mjs', import.meta.url),
  );
  for (const args of [['http://127.0.0.1:1', '--sign-in'], ['--help']]) {
    const run = spawnSync(process.execPath, [script, ...args], {
      encoding: 'utf8',
      timeout: 20_000,
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /Use node tools\/release\/platform-versions\.mjs/);
    assert.equal(run.stdout, '');
  }
});
