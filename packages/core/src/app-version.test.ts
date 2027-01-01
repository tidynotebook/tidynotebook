import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appVersionPattern,
  appVersionText,
  readAppBuild,
} from './app-version.ts';

const commit = 'f42ca30f112233445566778899aabbccddeeff00';

await test('a release and a build of main have different texts', () => {
  assert.equal(appVersionText('0.39.0', commit, true), '0.39.0+f42ca30f');
  assert.equal(appVersionText('0.39.0', commit, false), '0.39.0+main.f42ca30f');
});

await test('a text needs a stable number and a full commit', () => {
  for (const number of ['', 'v0.39.0', '0.39', '0.39.0-rc.1', '00.1.0'])
    assert.throws(() => appVersionText(number, commit, true), /MAJOR/);
  for (const wrong of ['', 'f42ca30f', commit.toUpperCase()])
    assert.throws(() => appVersionText('0.39.0', wrong, true), /commit/);
});

await test('a build reads back from its text and its commit', () => {
  for (const version of ['0.39.0+f42ca30f', '0.39.0+main.f42ca30f'])
    assert.deepEqual(readAppBuild(version, commit), { version, commit });
});

await test('the version field has a closed form', () => {
  for (const version of [
    '0.39.0+f42ca30f',
    '0.39.0+main.f42ca30f',
    'development',
    'unknown',
  ])
    assert.match(version, appVersionPattern);
  for (const other of [commit, `0.39.0+${commit}`, '0.39.0', 'token', ''])
    assert.doesNotMatch(other, appVersionPattern);
});

await test('a build without a commit is a development build', () => {
  const development = { version: 'development', commit: null };
  assert.deepEqual(readAppBuild(undefined, undefined), development);
  assert.deepEqual(readAppBuild('', ''), development);
  assert.deepEqual(readAppBuild('development', null), development);
});

await test('a wrong text or commit names no build', () => {
  for (const [version, sha] of [
    ['0.39.0+f42ca30f', 'a'.repeat(40)],
    ['0.39.0+f42ca30f', undefined],
    ['0.39.0+f42ca30f', 'f42ca30f'],
    ['0.39.0+dev.f42ca30f', commit],
    ['0.39.0+f42ca30f\n', commit],
    ['0.39.0', commit],
    ['development', commit],
    [undefined, commit],
    [{ version: '0.39.0+f42ca30f' }, commit],
    ['0.39.0+f42ca30f', [commit]],
  ])
    assert.equal(readAppBuild(version, sha), null);
});
