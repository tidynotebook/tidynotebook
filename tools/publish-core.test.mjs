import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { image, sourceImageAnnotation } from './core-release.mjs';
import { root } from './workspace.mjs';

const amd64 = 'sha256:' + '1'.repeat(64);
const arm64 = 'sha256:' + '2'.repeat(64);
const index = 'sha256:' + '3'.repeat(64);
const sourceManifest = '{"schemaVersion":2}';
const source =
  'sha256:' + createHash('sha256').update(sourceManifest).digest('hex');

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
import { appendFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
appendFileSync(process.env.CALLS, JSON.stringify(args) + '\\n');
const metadata = args.includes('--metadata-file') && args[args.indexOf('--metadata-file') + 1];
if (metadata) writeFileSync(metadata, JSON.stringify({
  'containerimage.descriptor': { digest: '${index}' },
}));
`,
    { mode: 0o700 },
  );
  const shim = join(directory, 'registry.mjs');
  await writeFile(
    shim,
    `import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
globalThis.fetch = async (url) => {
  if (String(url).startsWith('https://ghcr.io/token?'))
    return Response.json({ token: 'fake' });
  if (String(url).endsWith('/1.2.3-source')) {
    if (!process.env.EXISTING_SOURCE && !existsSync(process.env.CALLS))
      return Response.json({ errors: [{ code: 'MANIFEST_UNKNOWN' }] }, { status: 404 });
    const body = process.env.EXISTING_SOURCE === 'wrong' ? '{}' : '${sourceManifest}';
    const digest = 'sha256:' + createHash('sha256').update(body).digest('hex');
    return new Response(body, { headers: { 'docker-content-digest': digest } });
  }
  if (String(url) !== 'https://ghcr.io/v2/tidynotebook/tidynotebook/manifests/1.2.3')
    throw new Error('Unexpected registry request: ' + url);
  const status = Number(process.env.REGISTRY_STATUS ?? '404');
  const code = process.env.REGISTRY_CODE ?? 'MANIFEST_UNKNOWN';
  return Response.json({ errors: [{ code }] }, { status });
};`,
  );
  const result = spawnSync(
    process.execPath,
    ['--import', shim, join(root, 'tools/publish-core.mjs')],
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
        SOURCE_DIGEST: source,
        ...overrides,
      },
    },
  );
  const entries = (await readFile(calls, 'utf8').catch(() => ''))
    .split('\n')
    .filter(Boolean);
  /** @type {unknown} */
  const invocation = JSON.parse('[' + entries.join(',') + ']');
  return {
    ...result,
    calls: invocation,
    output: await readFile(output, 'utf8').catch(() => ''),
    metadata: join(directory, 'core-index.json'),
  };
}

await test('publication offers the matching source before publishing the runtime index', async (context) => {
  const result = await publication(context);
  assert.equal(result.status, 0, result.stderr);
  const indexCommand = [
    'buildx',
    'imagetools',
    'create',
    '--tag',
    image + ':1.2.3',
    '--metadata-file',
    result.metadata,
    '--annotation',
    'index:' + sourceImageAnnotation + '=' + image + '@' + source,
    image + '@' + amd64,
    image + '@' + arm64,
  ];
  assert.deepEqual(result.calls, [
    [
      'buildx',
      'imagetools',
      'create',
      '--prefer-index=false',
      '--tag',
      image + ':1.2.3-source',
      image + '@' + source,
    ],
    indexCommand,
  ]);
  assert.equal(result.output, `digest=${index}\n`);

  const retry = await publication(context, { EXISTING_SOURCE: 'same' });
  assert.equal(retry.status, 0, retry.stderr);
  assert.deepEqual(retry.calls, [
    indexCommand.map((argument) =>
      argument === result.metadata ? retry.metadata : argument,
    ),
  ]);
});

await test('publication rejects invalid inputs and conflicting fixed tags', async (context) => {
  for (const fault of [
    { GITHUB_REF: 'refs/heads/main' },
    { GITHUB_REF: 'refs/tags/v0.01.2' },
    { AMD64_DIGEST: 'unexpected' },
    { ARM64_DIGEST: amd64 },
    { SOURCE_DIGEST: amd64 },
    { EXISTING_SOURCE: 'wrong' },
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
