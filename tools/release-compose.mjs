/**
 * The Compose file of a release.
 *
 * deploy/compose.yaml names the core image by its version tag. Each release
 * publishes that file as the release asset compose.yaml with the tag of the
 * release, so `releases/latest/download/compose.yaml` always starts the
 * latest release.
 *
 *   node tools/release-compose.mjs 1.2.3 > compose.yaml   # the release asset
 *   node tools/release-compose.mjs 1.2.3 --write          # the repository copy
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { image } from './core-release.mjs';
import { root } from './workspace.mjs';

export const composePath = join(root, 'deploy', 'compose.yaml');

/**
 * The text of the Compose file with every core image tag set to one version.
 *
 * @param {string} text
 * @param {string} version
 */
export function composeFor(text, version) {
  assert.match(version, /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/);
  const pin = new RegExp(
    `${image.replaceAll('.', '\\.')}:(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\b`,
    'g',
  );
  // The init service and the application run the same image.
  assert.equal(
    [...text.matchAll(pin)].length,
    2,
    'deploy/compose.yaml must name the core image by version twice.',
  );
  return text.replaceAll(pin, `${image}:${version}`);
}

if (import.meta.main) {
  const [version, flag, ...extra] = process.argv.slice(2);
  assert.ok(
    version && extra.length === 0 && (flag === undefined || flag === '--write'),
    'Use node tools/release-compose.mjs VERSION [--write].',
  );
  const text = composeFor(readFileSync(composePath, 'utf8'), version);
  if (flag === '--write') writeFileSync(composePath, text);
  else process.stdout.write(text);
}
