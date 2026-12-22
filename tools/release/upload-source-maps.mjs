/**
 * Uploads the hidden source maps of the browser to Sentry (record 0264).
 *
 * The operator runs it with the Sentry token of the releases, after the
 * image is published and before the image serves. The release workflow of
 * this repository holds no secret, so it does not run it. The script copies
 * the built assets out of the amd64 image, so the maps belong to the exact
 * files that the image serves, and uploads them for the release
 * `core@<commit>`, the release that the server gives each browser report.
 * The server never serves a map (record 0013).
 *
 * Usage: `SENTRY_AUTH_TOKEN=... AMD64_DIGEST=sha256:... SOURCE_SHA=<commit>
 * node tools/release/upload-source-maps.mjs`. `CORE_IMAGE` names another package than
 * the one of the releases. Without `SENTRY_AUTH_TOKEN` it uploads nothing and
 * stops without an error.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { image as releaseImage } from './core-image.mjs';

/**
 * The Sentry CLI, pinned to a release older than the release-age gate.
 * `@sentry/cli` 4 is only a shim that runs `npx -y sentry` with no version, so
 * the script calls the `sentry` package itself.
 */
const sentryCli = 'sentry@4.7.0';

/** The organization and the browser project of record 0049 of the cloud. */
const organization = process.env.SENTRY_ORG ?? 'tidynotebook';
const project = process.env.SENTRY_PROJECT ?? 'core-web';
const sentryUrl = process.env.SENTRY_URL ?? 'https://de.sentry.io/';

/**
 * The URL prefix of the uploaded files. The CLI joins the prefix and the file
 * name with no separator, so the prefix ends with a slash: without it, the
 * stored path of `clock.js` is `~/assetsclock.js`, which matches no URL.
 */
export const assetUrlPrefix = '~/assets/';

/**
 * The arguments of the source map upload for one release.
 *
 * @param {string} assets The directory of the built assets.
 * @param {string} release The release, `core@<commit>`.
 * @returns {string[]}
 */
export function sourcemapUploadArguments(assets, release) {
  // The CLI otherwise writes a debug ID snippet into each file before the
  // upload. The image serves the files without it, so the columns of the
  // uploaded maps no longer match the served code.
  return [
    'sourcemap',
    'upload',
    assets,
    '--no-rewrite',
    '--release',
    release,
    '--url-prefix',
    assetUrlPrefix,
    '--ext',
    'js',
    '--ext',
    'map',
    '--org',
    organization,
    '--project',
    project,
  ];
}

if (import.meta.main) {
  if ((process.env.SENTRY_AUTH_TOKEN ?? '') === '') {
    process.stdout.write('No SENTRY_AUTH_TOKEN: no source map is uploaded.\n');
    process.exit(0);
  }

  const digest = process.env.AMD64_DIGEST ?? '';
  assert.match(digest, /^sha256:[a-f0-9]{64}$/);
  const commit = process.env.SOURCE_SHA ?? '';
  assert.match(commit, /^[a-f0-9]{40}$/);
  const release = `core@${commit}`;
  const image = process.env.CORE_IMAGE ?? releaseImage;

  const work = mkdtempSync(join(tmpdir(), 'tidynotebook-maps-'));
  const container = `tidynotebook-maps-${String(process.pid)}`;
  /** @param {string} command @param {readonly string[]} args */
  const run = (command, args) =>
    execFileSync(command, args, { stdio: 'inherit', timeout: 300_000 });

  try {
    run('docker', ['pull', '--platform', 'linux/amd64', `${image}@${digest}`]);
    run('docker', ['create', '--name', container, `${image}@${digest}`]);
    run('docker', ['cp', `${container}:/app/web/dist/web/assets`, work]);
    const assets = join(work, 'assets');
    const maps = readdirSync(assets).filter((name) => name.endsWith('.map'));
    assert.ok(maps.length > 0, 'The image holds no source map.');
    // The CLI gets only the named variables. An inherited SENTRY_HOST or a
    // Sentry setting of the shell would change where the token and the maps
    // go, so the host comes from this script alone. The CLI also prefers a
    // stored personal login over SENTRY_AUTH_TOKEN, so the upload forces the
    // token of the environment.
    /** @type {Record<string, string>} */
    const cliEnvironment = {
      SENTRY_AUTH_TOKEN: process.env.SENTRY_AUTH_TOKEN ?? '',
      SENTRY_URL: sentryUrl,
      SENTRY_HOST: sentryUrl,
      SENTRY_FORCE_ENV_TOKEN: '1',
    };
    for (const name of [
      'PATH',
      'HOME',
      'TMPDIR',
      'HTTPS_PROXY',
      'HTTP_PROXY',
      'NO_PROXY',
    ]) {
      const value = process.env[name];
      if (value !== undefined) cliEnvironment[name] = value;
    }
    /** @param {readonly string[]} args */
    const cli = (args) =>
      execFileSync('npx', ['--yes', sentryCli, ...args], {
        stdio: 'inherit',
        timeout: 300_000,
        env: cliEnvironment,
      });
    cli(['release', 'create', `${organization}/${release}`, '-p', project]);
    cli(sourcemapUploadArguments(assets, release));
    cli(['release', 'finalize', `${organization}/${release}`]);
  } finally {
    try {
      execFileSync('docker', ['rm', '--force', container], {
        stdio: 'ignore',
        timeout: 60_000,
      });
    } catch {
      // The container was never made, so there is nothing to remove.
    }
    rmSync(work, { recursive: true, force: true });
  }
}
