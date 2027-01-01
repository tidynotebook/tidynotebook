import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { root } from '../workspace.mjs';
import {
  makesRelease,
  places,
  versionFailures,
  versionOfBuild,
  withVersion,
  writeVersion,
  appNumber,
} from './app-version.mjs';

const commit = 'f42ca30f112233445566778899aabbccddeeff00';
const releaseSource = { version: '0.39.0', parentVersion: '0.38.40' };
const laterSource = { version: '0.39.0', parentVersion: '0.39.0' };

const portable = 'integrations/tidy-notebook/plugin.json';

/** The files of this repository as a release writes them.
 * @param {string} version @param {string} [notes] */
function filesAt(version, notes = `${version}: News.`) {
  const texts = new Map(
    places.map((place) => [
      place.path,
      withVersion(place, readFileSync(join(root, place.path), 'utf8'), version),
    ]),
  );
  texts.set(
    portable,
    (texts.get(portable) ?? '').replace(/(?<="release_notes": ")[^"]*/, notes),
  );
  texts.set(
    'CHANGELOG.md',
    `## Unreleased\n\n## ${version} - 2027-01-02\n\n## 0.1.0 - 2026-01-01\n`,
  );
  /** @param {string} path */
  return (path) => texts.get(path) ?? '';
}

await test('the source decides the text, so the hosted and the released image of one commit agree', () => {
  assert.equal(
    versionOfBuild(releaseSource, commit, 'refs/heads/main'),
    '0.39.0+f42ca30f',
  );
  assert.equal(
    versionOfBuild(releaseSource, commit, 'refs/tags/v0.39.0'),
    '0.39.0+f42ca30f',
  );
  assert.equal(
    versionOfBuild(laterSource, commit, 'refs/heads/main'),
    '0.39.0+main.f42ca30f',
  );
});

await test('only a higher number makes a release', () => {
  assert.equal(makesRelease('0.100.0', '0.99.9'), true);
  assert.equal(makesRelease('0.38.40', null), false);
  assert.equal(makesRelease('0.38.40', '0.39.0'), false);
  assert.equal(makesRelease(null, '0.39.0'), false);
});

await test('a tag of another number or on a later commit is refused', () => {
  assert.throws(
    () => versionOfBuild(releaseSource, commit, 'refs/tags/v0.39.1'),
    /must name the version/,
  );
  assert.throws(
    () => versionOfBuild(laterSource, commit, 'refs/tags/v0.39.0'),
    /must be on the commit of main that changes the version/,
  );
});

await test('one command gives each place the new number', () => {
  assert.deepEqual(versionFailures('0.39.0', filesAt('0.39.0')), []);
  const stale = versionFailures('0.39.1', filesAt('0.39.0'));
  assert.equal(stale.length, places.length + 2);
});

await test('a write formats the files, and can run again when that fails', () => {
  const text = filesAt('0.38.40');
  /** @type {Map<string, string>} */
  const disk = new Map();
  /** @type {string[]} */
  const steps = [];
  let formatter = false;
  const files = {
    /** @param {string} path */
    read: (path) => disk.get(path) ?? text(path),
    /** @param {string} path @param {string} next */
    write: (path, next) => {
      steps.push(path);
      disk.set(path, next);
    },
    /** @param {string[]} paths */
    format: (paths) => {
      assert.ok(formatter, 'no formatter');
      steps.push(`format ${String(paths.length)}`);
    },
  };
  assert.throws(() => writeVersion('0.39.0', files), /no formatter/);
  assert.ok(!steps.includes('package.json'));
  formatter = true;
  steps.length = 0;
  assert.equal(writeVersion('0.39.0', files), places.length);
  assert.deepEqual(steps.slice(-2), [
    `format ${String(places.length - 1)}`,
    'package.json',
  ]);
  assert.throws(() => writeVersion('0.39.0', files), /higher than 0\.39\.0/);
});

await test('the release notes of the plugin name the version', () => {
  for (const notes of [
    'First release.',
    '0.38.40: News.',
    '',
    '0.39.0: ',
    '0.39.0:  ',
  ])
    assert.deepEqual(versionFailures('0.39.0', filesAt('0.39.0', notes)), [
      `release_notes in ${portable} must start with "0.39.0: " and tell what is new.`,
    ]);
});

await test('the plugins keep their own number only until the first common release', () => {
  const plugins = places
    .map(({ path }) => path)
    .filter((path) => path.startsWith('integrations/'));
  assert.equal(plugins.length, 3);
  /** @param {string} version */
  const withOldPlugins = (version) => {
    const common = filesAt(version);
    const old = filesAt('0.2.7');
    return versionFailures(version, (path) =>
      (plugins.includes(path) ? old : common)(path),
    );
  };
  assert.deepEqual(withOldPlugins('0.38.40'), []);
  assert.equal(withOldPlugins('0.39.0').length, plugins.length + 1);
});

await test('a place that loses its number is refused', () => {
  const [place] = places;
  assert.ok(place);
  assert.throws(() => withVersion(place, '{}', '0.39.0'), /must name/);
  const text = '{\n  "version": "0.38.40",\n}';
  for (const version of ['v1.2.3', '1.2.3-rc.1', '01.2.3'])
    assert.throws(() => withVersion(place, text, version));
});

await test('this repository names one version', () => {
  assert.deepEqual(versionFailures(appNumber()), []);
});

await test('the server of the image gets the version', () => {
  // Without the argument in its own stage, the variable is empty, and each
  // event says `unknown` with no error.
  const runner = readFileSync(join(root, 'Dockerfile'), 'utf8')
    .split(/^FROM /m)
    .at(-1);
  assert.match(
    runner ?? '',
    /^ARG APP_VERSION$[\s\S]*^ENV TIDYNOTEBOOK_BUILD_VERSION=\$APP_VERSION$/m,
  );
});
