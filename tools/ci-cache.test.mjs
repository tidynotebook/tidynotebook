import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { buildWithCache, imageCache } from './ci-cache.mjs';

const runtime = {
  ACTIONS_RUNTIME_TOKEN: 'test-runtime-token',
  ACTIONS_RESULTS_URL: 'https://cache.example.com',
};

await test('each architecture reads its own cache', () => {
  for (const arch of ['amd64', 'arm64'])
    assert.deepEqual(imageCache(arch, runtime), [
      `type=gha,version=2,scope=core-${arch},timeout=60s`,
    ]);
});

await test('missing runtime auth and explicit disable select a cold build', () => {
  for (const change of [
    { ACTIONS_RUNTIME_TOKEN: '' },
    { ACTIONS_RESULTS_URL: '' },
    { CACHE_DISABLE: 'true' },
  ])
    assert.deepEqual(imageCache('amd64', { ...runtime, ...change }), []);
  assert.throws(() => imageCache('unknown', runtime));
});

await test('cache failure retries with the same image arguments and no remote cache', () => {
  /** @type {string[][]} */
  const calls = [];
  const args = ['buildx', 'build', '--load', '--provenance=false', '.'];
  const cache = ['--cache-from', ...imageCache('arm64', runtime)];
  const result = buildWithCache(
    args,
    (command) => {
      calls.push(command);
      return calls.length === 1 ? 1 : 0;
    },
    cache,
  );
  assert.equal(result, 0);
  assert.deepEqual(calls, [[...args, ...cache], args]);
  assert.equal(
    buildWithCache(args, () => 7, cache),
    7,
  );
  let attempts = 0;
  assert.equal(
    buildWithCache(args, () => ++attempts, []),
    1,
  );
  assert.equal(attempts, 1);
});

await test('the runtime action masks the token and exports only the cache runtime', () => {
  const temporary = mkdtempSync(join(tmpdir(), 'cache-runtime-'));
  try {
    const environmentPath = join(temporary, 'env');
    const result = spawnSync(
      process.execPath,
      ['.github/actions/cache-runtime/index.mjs'],
      {
        env: { ...runtime, GITHUB_ENV: environmentPath },
        encoding: 'utf8',
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      result.stdout,
      `::add-mask::${runtime.ACTIONS_RUNTIME_TOKEN}\n`,
    );
    assert.equal(
      readFileSync(environmentPath, 'utf8'),
      `ACTIONS_RUNTIME_TOKEN=${runtime.ACTIONS_RUNTIME_TOKEN}\nACTIONS_RESULTS_URL=${runtime.ACTIONS_RESULTS_URL}\n`,
    );
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
});
