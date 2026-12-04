import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { nativeImages, readManifest } from './core-release.mjs';
import { root } from './workspace.mjs';

const amd64 = 'sha256:' + '1'.repeat(64);
const arm64 = 'sha256:' + '2'.repeat(64);
const index = {
  manifests: [
    { platform: { os: 'linux', architecture: 'amd64' }, digest: amd64 },
    { platform: { os: 'linux', architecture: 'arm64' }, digest: arm64 },
  ],
};

await test('release readback proves bytes and both native child digests', async () => {
  const body = JSON.stringify(index);
  const digest = 'sha256:' + createHash('sha256').update(body).digest('hex');
  const reply = () =>
    new Response(body, { headers: { 'docker-content-digest': digest } });
  const result = await readManifest(reply(), digest);
  assert.deepEqual(nativeImages(result.value), [
    { arch: 'amd64', digest: amd64 },
    { arch: 'arm64', digest: arm64 },
  ]);
  await assert.rejects(readManifest(reply(), amd64));
  await assert.rejects(readManifest(new Response(body)));
  await assert.rejects(readManifest(new Response('', { status: 404 })));
  assert.throws(() => nativeImages({ manifests: index.manifests.slice(0, 1) }));
  assert.throws(() =>
    nativeImages({ manifests: [index.manifests[0], index.manifests[0]] }),
  );
});

await test('local application refuses to reset another worktree or a remote context', (context) => {
  const dir = mkdtempSync(join(tmpdir(), 'local-application-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  const local = join(dir, 'tools/local');
  mkdirSync(local, { recursive: true });
  copyFileSync(
    join(root, 'tools/local/application.sh'),
    join(local, 'application.sh'),
  );
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(
    join(bin, 'docker'),
    [
      '#!/usr/bin/env bash',
      'case "$1" in',
      '  context) printf "%s\\n" "$FIXTURE_ENDPOINT" ;;',
      '  ps) printf "%s\\n" "fixture-container" ;;',
      '  inspect) printf "%s\\n" "/another/worktree" ;;',
      '  *) echo "unexpected Docker mutation" >&2; exit 1 ;;',
      'esac',
    ].join('\n'),
    { mode: 0o700 },
  );
  for (const { endpoint, expected } of [
    { endpoint: 'ssh://remote', expected: /requires a local Docker context/ },
    {
      endpoint: 'unix:///var/run/docker.sock',
      expected: /Stop the local application from its worktree first/,
    },
  ]) {
    const result = spawnSync('bash', [join(local, 'application.sh'), 'start'], {
      encoding: 'utf8',
      timeout: 5_000,
      env: {
        ...process.env,
        PATH: bin + ':' + process.env.PATH,
        XDG_CACHE_HOME: dir,
        DOCKER_HOST: '',
        FIXTURE_ENDPOINT: String(endpoint),
      },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, expected);
    assert.doesNotMatch(result.stderr, /unexpected Docker mutation/);
  }
});
