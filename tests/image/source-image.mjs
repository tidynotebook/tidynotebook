import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { distributionManifest } from '../../tools/distribution-target.mjs';
import { sourceMatches, sourceRows } from '../../tools/native-sources.mjs';
import { readJson } from '../../tools/workspace.mjs';

const directory = process.argv[2];
assert.ok(directory, 'Give the exported source image licenses directory.');
for (const name of ['base-source', 'runner-source', 'sharp-source']) {
  const folder = join(directory, name);
  const expected = await distributionManifest(`tools/${name}s.json`);
  const manifest = await readJson(join(folder, 'manifest.json'));
  assert.deepEqual(manifest, expected);
  for (const { file, sha256 } of sourceRows(expected.sources))
    assert.ok(sourceMatches(await readFile(join(folder, file)), sha256), file);
}

const core = join(directory, 'core-source.tar.gz');
const files = execFileSync('tar', ['-tzf', core], {
  encoding: 'utf8',
  timeout: 30_000,
}).split('\n');
for (const file of [
  'LICENSE',
  'Dockerfile',
  'docker/entrypoint.sh',
  'pnpm-lock.yaml',
  'apps/server/package.json',
  'apps/web/package.json',
  'tools/native-sources.mjs',
]) {
  assert.ok(files.includes(file), file);
  assert.deepEqual(
    execFileSync('tar', ['-xOf', core, file], { timeout: 30_000 }),
    await readFile(file),
    file,
  );
}
process.stdout.write(
  'The source image contains the matching source and build inputs.\n',
);
