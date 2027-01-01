import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { nativeImages, readManifest, releaseCommit } from './core-release.mjs';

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

await test('the release is the commit that changes the version, also when main is newer', () => {
  /** @type {Record<string, { number: string | null; parent: string }>} */
  const history = {
    newest: { number: '0.39.0', parent: 'release' },
    release: { number: '0.39.0', parent: 'before' },
    before: { number: '0.38.40', parent: 'first' },
  };
  /** @param {string} version @param {string} newest */
  const find = (version, newest) =>
    releaseCommit(
      version,
      newest,
      (sha) => history[sha]?.number ?? null,
      (sha) => history[sha]?.parent ?? '',
    );
  assert.equal(find('0.39.0', 'newest'), 'release');
  assert.equal(find('0.39.0', 'release'), 'release');
  assert.throws(() => find('0.39.0', 'before'), /does not name 0\.39\.0/);
  assert.throws(() => find('0.38.40', 'before'), /must be higher/);
});
