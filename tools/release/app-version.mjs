/**
 * The version text of an image build.
 *
 * The number comes from the `version` of the root `package.json`, which is the
 * one source of it. A release tag must name the same number. Each other ref
 * gives the text of a build of the main branch.
 *
 *   node tools/release/app-version.mjs COMMIT REF
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { appVersionText } from '../../packages/core/src/app-version.ts';
import { record, root } from '../workspace.mjs';
import { changelogEntries } from './release-notes.mjs';
import { versionFromRef } from './core-image.mjs';
import { composePath, namesVersion } from './release-compose.mjs';

/** The version number of the app. */
export function appNumber() {
  return String(
    record(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')))
      .version,
  );
}

/**
 * @param {string} number
 * @param {string} commit
 * @param {string} ref
 */
export function versionOfBuild(number, commit, ref) {
  const release = ref.startsWith('refs/tags/');
  if (release)
    assert.equal(
      versionFromRef(ref),
      number,
      'The release tag must name the version of package.json.',
    );
  return appVersionText(number, commit, release);
}

/**
 * The places that name another version than the one of `package.json`.
 *
 * @param {string} number
 * @param {{ compose: string; changelog: string }} files
 * @returns {string[]}
 */
export function versionFailures(number, { compose, changelog }) {
  const failures = [];
  if (!namesVersion(compose, number))
    failures.push(
      `deploy/compose.yaml must name the image ${number}, the version of package.json.`,
    );
  const newest = changelogEntries(changelog).find((entry) => entry.date !== '');
  if (newest?.version !== number)
    failures.push(
      `The newest dated entry of CHANGELOG.md is ${String(newest?.version)}; package.json says ${number}.`,
    );
  return failures;
}

/** The places of this repository that name another version. */
export function repositoryVersionFailures() {
  return versionFailures(appNumber(), {
    compose: readFileSync(composePath, 'utf8'),
    changelog: readFileSync(join(root, 'CHANGELOG.md'), 'utf8'),
  });
}

if (import.meta.main) {
  const [commit, ref, ...extra] = process.argv.slice(2);
  assert.ok(
    commit && ref && extra.length === 0,
    'Use node tools/release/app-version.mjs COMMIT REF.',
  );
  process.stdout.write(`${versionOfBuild(appNumber(), commit, ref)}\n`);
}
