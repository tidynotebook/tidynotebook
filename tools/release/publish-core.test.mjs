import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { image } from './core-release.mjs';
import { root } from '../workspace.mjs';

const amd64 = 'sha256:' + '1'.repeat(64);
const arm64 = 'sha256:' + '2'.repeat(64);
const index = 'sha256:' + '3'.repeat(64);

/** @param {import('node:test').TestContext} context
 * @param {Record<string, string>} overrides */
async function publication(context, overrides = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'core-publication-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const calls = join(directory, 'calls');
  const output = join(directory, 'output');
  await writeFile(
    join(directory, 'docker'),
    `#!${process.execPath}
import { writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
writeFileSync(process.env.CALLS, JSON.stringify(args));
const metadata = args[args.indexOf('--metadata-file') + 1];
writeFileSync(metadata, JSON.stringify({
  'containerimage.descriptor': { digest: '${index}' },
}));
`,
    { mode: 0o700 },
  );
  const shim = join(directory, 'registry.mjs');
  await writeFile(
    shim,
    `globalThis.fetch = async (url) => {
  if (String(url).startsWith('https://ghcr.io/token?'))
    return Response.json({ token: 'fake' });
  if (String(url) !== 'https://ghcr.io/v2/tidynotebook/tidynotebook/manifests/1.2.3')
    throw new Error('Unexpected registry request: ' + url);
  const status = Number(process.env.REGISTRY_STATUS ?? '404');
  const code = process.env.REGISTRY_CODE ?? 'MANIFEST_UNKNOWN';
  return Response.json({ errors: [{ code }] }, { status });
};`,
  );
  const result = spawnSync(
    process.execPath,
    ['--import', shim, join(root, 'tools/release/publish-core.mjs')],
    {
      encoding: 'utf8',
      timeout: 5_000,
      env: {
        ...process.env,
        PATH: `${directory}:${process.env.PATH}`,
        CALLS: calls,
        RUNNER_TEMP: directory,
        GITHUB_REF: 'refs/tags/v1.2.3',
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: join(directory, 'summary'),
        AMD64_DIGEST: amd64,
        ARM64_DIGEST: arm64,
        ...overrides,
      },
    },
  );
  /** @type {unknown} */
  const invocation = JSON.parse(
    await readFile(calls, 'utf8').catch(() => '[]'),
  );
  return {
    ...result,
    calls: invocation,
    output: await readFile(output, 'utf8').catch(() => ''),
    metadata: join(directory, 'core-index.json'),
  };
}

await test('publication creates the fixed tag from both build digests', async (context) => {
  const result = await publication(context);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.calls, [
    'buildx',
    'imagetools',
    'create',
    '--tag',
    image + ':1.2.3',
    '--metadata-file',
    result.metadata,
    image + '@' + amd64,
    image + '@' + arm64,
  ]);
  assert.equal(result.output, `digest=${index}\n`);
});

await test('publication requires a stable tag, two digests and an unused version', async (context) => {
  for (const fault of [
    { GITHUB_REF: 'refs/heads/main' },
    { GITHUB_REF: 'refs/tags/v0.01.2' },
    { AMD64_DIGEST: 'unexpected' },
    { ARM64_DIGEST: amd64 },
    { REGISTRY_STATUS: '200' },
    { REGISTRY_STATUS: '503' },
    { REGISTRY_CODE: 'DENIED' },
  ]) {
    const result = await publication(context, fault);
    assert.notEqual(result.status, 0);
    assert.deepEqual(result.calls, []);
    assert.equal(result.output, '');
  }
});
