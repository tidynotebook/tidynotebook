import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { nativeImages, readManifest } from './core-release.mjs';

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
