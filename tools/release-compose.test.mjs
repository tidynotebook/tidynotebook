import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { image } from './core-release.mjs';
import { composeFor, composePath } from './release-compose.mjs';

test('the release Compose file names the release image in both services', async () => {
  const text = await readFile(composePath, 'utf8');
  const released = composeFor(text, '9.8.7');
  assert.equal(released.split(`${image}:9.8.7`).length - 1, 2);
  assert.doesNotMatch(released, new RegExp(`${image}:(?!9\\.8\\.7\\b)`));
  assert.equal(composeFor(released, '9.8.7'), released);
});

test('a version that is not a stable release is refused', async () => {
  const text = await readFile(composePath, 'utf8');
  assert.throws(() => composeFor(text, 'v1.2.3'));
  assert.throws(() => composeFor(text, '1.2.3-rc.1'));
});

test('a Compose file without both image pins is refused', () => {
  assert.throws(() => composeFor(`image: ${image}:1.2.3\n`, '1.2.4'), /twice/);
});

test('the published Compose file names no product code name', async () => {
  const text = await readFile(composePath, 'utf8');
  const names = text.replaceAll(/NOTESAPP_[A-Z0-9_]*/g, '');
  assert.doesNotMatch(names, /notesapp/i);
});
