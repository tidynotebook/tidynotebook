/**
 * The Compose file of a release.
 *
 * deploy/compose.yaml names the core image by its version tag. The release
 * notes pull request writes the tag of the next release into it, the release
 * workflow refuses a tag whose file names another version, and the published
 * GitHub Release gets the file as its asset compose.yaml. So
 * `releases/latest/download/compose.yaml` always starts the latest release.
 *
 *   node tools/release/release-compose.mjs write VERSION    # the release notes PR
 *   node tools/release/release-compose.mjs check VERSION    # the release workflow
 *   node tools/release/release-compose.mjs upload TAG       # the published release
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { image, versionFromRef } from './core-image.mjs';
import { record, root } from '../workspace.mjs';

export const composePath = join(root, 'deploy', 'compose.yaml');
export const assetName = 'compose.yaml';

const versionPattern = '(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)';

/**
 * The pattern of a core image tag: the whole tag, up to the end of the image
 * reference, so `1.2.3-rc.1` is one tag and never the release `1.2.3`. The
 * reference ends at a digest, a space, a quote, the close of an interpolation
 * default, or the end of the line.
 */
function pinPattern() {
  return new RegExp(
    `${image.replaceAll('.', '\\.')}:([\\w.-]+)(?=[@\\s"'}]|$)`,
    'gm',
  );
}

/** Every core image tag of a Compose file. @param {string} text */
function pins(text) {
  return [...text.matchAll(pinPattern())];
}

/**
 * The text of the Compose file with every core image tag set to one version.
 *
 * @param {string} text
 * @param {string} version
 */
export function composeFor(text, version) {
  assert.match(version, new RegExp(`^${versionPattern}$`));
  // The init service and the application run the same image.
  assert.equal(
    pins(text).length,
    2,
    'deploy/compose.yaml must name the core image by version twice.',
  );
  // One pass, so a new tag is never matched again as an old one.
  return text.replace(pinPattern(), `${image}:${version}`);
}

/**
 * Whether the Compose file names one version, and only that one.
 *
 * @param {string} text
 * @param {string} version
 */
export function namesVersion(text, version) {
  const found = pins(text);
  return found.length === 2 && found.every((match) => match[1] === version);
}

/** @param {string} version */
function requireNamed(version) {
  assert.ok(
    namesVersion(readFileSync(composePath, 'utf8'), version),
    `deploy/compose.yaml does not name ${image}:${version}. Run node tools/release/release-compose.mjs write ${version} in the release notes pull request.`,
  );
}

/** @param {string[]} args */
function gh(args) {
  return execFileSync('gh', args, { encoding: 'utf8', timeout: 60_000 });
}

/** Attach the file to a published release, and prove that it is there.
 * @param {string} tag */
function upload(tag) {
  const version = versionFromRef('refs/tags/' + tag);
  requireNamed(version);
  const output = process.env.RUNNER_TEMP;
  assert.ok(output, 'RUNNER_TEMP names the folder of the asset.');
  const file = join(output, assetName);
  writeFileSync(file, readFileSync(composePath, 'utf8'));
  gh(['release', 'upload', tag, file, '--clobber']);
  const assets = record(
    JSON.parse(gh(['release', 'view', tag, '--json', 'assets'])),
  ).assets;
  assert.ok(Array.isArray(assets));
  assert.ok(
    assets.some((asset) => record(asset).name === assetName),
    `The release ${tag} has no ${assetName} asset.`,
  );
  process.stdout.write(`Attached ${assetName} to ${tag}.\n`);
}

if (import.meta.main) {
  const [action, value, ...extra] = process.argv.slice(2);
  assert.ok(
    value && extra.length === 0,
    'Use node tools/release/release-compose.mjs write VERSION, check VERSION or upload TAG.',
  );
  if (action === 'write')
    writeFileSync(
      composePath,
      composeFor(readFileSync(composePath, 'utf8'), value),
    );
  else if (action === 'check') requireNamed(value);
  else if (action === 'upload') upload(value);
  else assert.fail(`Unknown action ${String(action)}.`);
}
