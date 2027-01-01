import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { root } from '../workspace.mjs';
import { image } from './core-image.mjs';
import {
  repositoryVersionFailures,
  versionFailures,
  versionOfBuild,
} from './app-version.mjs';

const commit = 'f42ca30f112233445566778899aabbccddeeff00';

/** @param {string} version */
function files(version) {
  return {
    compose: `image: ${image}:${version}\nimage: ${image}:${version}\n`,
    changelog: `## Unreleased\n\n## ${version} - 2027-01-02\n\n## 0.1.0 - 2026-01-01\n`,
  };
}

await test('only a release tag makes the text of a release', () => {
  assert.equal(
    versionOfBuild('0.39.0', commit, 'refs/tags/v0.39.0'),
    '0.39.0+f42ca30f',
  );
  assert.equal(
    versionOfBuild('0.39.0', commit, 'refs/heads/main'),
    '0.39.0+main.f42ca30f',
  );
});

await test('a tag of another number is refused', () => {
  assert.throws(
    () => versionOfBuild('0.39.0', commit, 'refs/tags/v0.39.1'),
    /must name the version/,
  );
});

await test('each place must name the version of package.json', () => {
  assert.deepEqual(versionFailures('0.39.0', files('0.39.0')), []);
  const failures = versionFailures('0.39.0', files('0.38.40'));
  assert.equal(failures.length, 2);
  assert.match(failures[0] ?? '', /compose\.yaml/);
  assert.match(failures[1] ?? '', /0\.38\.40; package\.json says 0\.39\.0/);
});

await test('this repository names one version', () => {
  assert.deepEqual(repositoryVersionFailures(), []);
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
