import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { image } from './core-release.mjs';
import { places, withVersion } from './app-version.mjs';
import { composePath, namesVersion } from './release-compose.mjs';
import { root } from '../workspace.mjs';

/** @param {string} text @param {string} version */
function composeFor(text, version) {
  const place = places.find(({ path }) => path === 'deploy/compose.yaml');
  assert.ok(place);
  return withVersion(place, text, version);
}

await test('the release Compose file names the release image in both services', async () => {
  const text = await readFile(composePath, 'utf8');
  const released = composeFor(text, '9.8.7');
  assert.equal(released.split(`${image}:9.8.7`).length - 1, 2);
  assert.ok(namesVersion(released, '9.8.7'));
  assert.equal(namesVersion(released, '9.8.6'), false);
  assert.equal(composeFor(released, '9.8.7'), released);
});

await test('one service on another version does not name the release', () => {
  const text = `image: ${image}:1.2.3\nimage: ${image}:1.2.4\n`;
  assert.equal(namesVersion(text, '1.2.3'), false);
  assert.ok(namesVersion(composeFor(text, '1.2.4'), '1.2.4'));
});

await test('a version that is not a stable release is refused', async () => {
  const text = await readFile(composePath, 'utf8');
  assert.throws(() => composeFor(text, 'v1.2.3'));
  assert.throws(() => composeFor(text, '1.2.3-rc.1'));
});

await test('a Compose file without both image pins is refused', () => {
  assert.throws(() => composeFor(`image: ${image}:1.2.3\n`, '1.2.4'), /2 time/);
  assert.equal(namesVersion(`image: ${image}:1.2.3\n`, '1.2.3'), false);
});

await test('check fails when the repository file names another version', () => {
  const result = spawnSync(
    process.execPath,
    ['tools/release/release-compose.mjs', 'check', '999.0.0'],
    { cwd: root, encoding: 'utf8', timeout: 30_000 },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /does not name .*:999\.0\.0/);
});

await test('the published Compose file names no product code name', async () => {
  const text = await readFile(composePath, 'utf8');
  // An old NOTESAPP_ name stays only as the fallback of its new name.
  const names = text
    .replaceAll(/\$\{TIDYNOTEBOOK_([A-Z0-9_]+):-\$\{NOTESAPP_\1:-/g, '')
    .replaceAll(/TIDYNOTEBOOK_[A-Z0-9_]*/g, '');
  assert.doesNotMatch(names, /notesapp/i);
});

await test('a prerelease tag never names the release', () => {
  const text = `image: \${TIDYNOTEBOOK_IMAGE:-${image}:1.2.3-rc.1}\nimage: \${TIDYNOTEBOOK_IMAGE:-${image}:1.2.3-rc.1}\n`;
  assert.equal(namesVersion(text, '1.2.3'), false);
  assert.ok(namesVersion(composeFor(text, '2.0.0'), '2.0.0'));
  assert.doesNotMatch(composeFor(text, '2.0.0'), /rc/);
});

await test('a new version that starts with the old one is written once', () => {
  const text = `image: \${TIDYNOTEBOOK_IMAGE:-${image}:0.38.22}\nimage: \${TIDYNOTEBOOK_IMAGE:-${image}:0.38.22}\n`;
  const written = composeFor(text, '0.38.220');
  assert.ok(namesVersion(written, '0.38.220'));
  assert.doesNotMatch(written, /0\.38\.2200/);
});
