/** Read release evidence and print the operator's next command. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { changelogEntry, releaseNotes } from './release-notes.mjs';
import { hasPassingCheck } from './ci-scope.mjs';
import { assetName, namesVersion } from './release-compose.mjs';
import { record } from './workspace.mjs';

import { image, repository, versionFromRef } from './core-image.mjs';

export { image, versionFromRef };

/** @param {...unknown} parts */
function print(...parts) {
  process.stdout.write(parts.join(' ') + '\n');
}

/** @param {string[]} args */
function gh(args) {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 8 * 1024 * 1024,
  });
}

/** @param {string} path */
function api(path) {
  return record(JSON.parse(gh(['api', 'repos/' + repository + '/' + path])));
}

/** @param {string} path @param {string} key */
function results(path, key) {
  const value = api(path)[key];
  assert.ok(
    Array.isArray(value),
    'GitHub did not return the requested records.',
  );
  return value;
}

/** @param {unknown} value */
function sourceSha(value) {
  assert.ok(typeof value === 'string' && /^[a-f0-9]{40}$/.test(value));
  return value;
}

/** @param {string} sha */
function changelog(sha) {
  const file = api('contents/CHANGELOG.md?ref=' + sha);
  assert.equal(file.encoding, 'base64');
  assert.equal(typeof file.content, 'string');
  return Buffer.from(String(file.content), 'base64').toString('utf8');
}

/** @param {string} version @param {string} sha */
function notes(version, sha) {
  const text = changelog(sha);
  const entry = changelogEntry(text, version);
  assert.ok(entry?.date, 'Commit dated release notes to main first.');
  const body = releaseNotes(text, version);
  assert.ok(body !== null && body.trim(), 'The release entry has no notes.');
  return body;
}

const indexTypes = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
];
const imageTypes = [
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
];

/** @param {string} token @param {string} ref @param {string[]} types */
function manifest(token, ref, types) {
  return fetch('https://ghcr.io/v2/' + repository + '/manifests/' + ref, {
    headers: { authorization: 'Bearer ' + token, accept: types.join(', ') },
    signal: AbortSignal.timeout(30_000),
  });
}

async function registryToken() {
  const reply = await fetch(
    'https://ghcr.io/token?service=ghcr.io&scope=repository:' +
      repository +
      ':pull',
    { signal: AbortSignal.timeout(30_000) },
  );
  assert.equal(reply.status, 200, 'Anonymous registry access failed.');
  const token = record(await reply.json()).token;
  assert.ok(typeof token === 'string' && token.length > 0);
  return token;
}

/** @param {string} version */
export async function requireUnusedVersion(version) {
  const response = await manifest(await registryToken(), version, [
    ...indexTypes,
    ...imageTypes,
  ]);
  assert.equal(
    response.status,
    404,
    'The version exists or registry access failed. Fixed versions cannot be replaced.',
  );
  const errors = record(await response.json()).errors;
  assert.ok(
    Array.isArray(errors) &&
      errors.length > 0 &&
      errors.every((error) =>
        ['MANIFEST_UNKNOWN', 'NAME_UNKNOWN'].includes(
          String(record(error).code),
        ),
      ),
    'Registry tag absence is not proved.',
  );
}

/** @param {Response} reply @param {string} [expected] */
export async function readManifest(reply, expected) {
  assert.equal(reply.status, 200, 'The public image manifest is unavailable.');
  const bytes = Buffer.from(await reply.arrayBuffer());
  const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
  assert.equal(reply.headers.get('docker-content-digest'), digest);
  if (expected) assert.equal(digest, expected);
  return { digest, value: record(JSON.parse(bytes.toString('utf8'))) };
}

/** @param {Record<string, unknown>} index */
export function nativeImages(index) {
  assert.ok(
    Array.isArray(index.manifests),
    'The version must be an image index.',
  );
  const images = index.manifests.map((item) => {
    const entry = record(item);
    const platform = record(entry.platform);
    const digest = String(entry.digest);
    assert.equal(platform.os, 'linux');
    assert.match(digest, /^sha256:[0-9a-f]{64}$/);
    return { arch: String(platform.architecture), digest };
  });
  assert.deepEqual(images.map(({ arch }) => arch).sort(), ['amd64', 'arm64']);
  assert.equal(new Set(images.map(({ digest }) => digest)).size, 2);
  return images;
}

/** @param {string} tag @param {string} version */
async function prepare(tag, version) {
  const sha = sourceSha(api('commits/main').sha);
  const runs = api(
    'actions/workflows/ci.yml/runs?head_sha=' +
      sha +
      '&branch=main&event=push&per_page=100',
  );
  assert.ok(
    hasPassingCheck(
      api(
        'commits/' +
          sha +
          '/check-runs?check_name=Check&filter=all&per_page=100',
      ),
      sha,
      runs,
    ),
    'Push CI must pass on the current main commit.',
  );
  /** @type {unknown} */
  const refs = JSON.parse(
    gh(['api', 'repos/' + repository + '/git/matching-refs/tags/' + tag]),
  );
  assert.ok(Array.isArray(refs));
  assert.ok(
    !refs.some((item) => record(item).ref === 'refs/tags/' + tag),
    'The tag already exists. Use verify for an existing tag.',
  );
  const access = record(
    JSON.parse(
      gh(['api', 'orgs/tidynotebook/packages/container/tidynotebook']),
    ),
  );
  assert.equal(access.visibility, 'public');
  assert.equal(record(access.repository).full_name, repository);
  const compose = record(
    api('contents/deploy/compose.yaml?ref=' + sha),
  ).content;
  assert.ok(typeof compose === 'string');
  assert.ok(
    namesVersion(Buffer.from(compose, 'base64').toString('utf8'), version),
    `deploy/compose.yaml on main does not name ${version}. Run node tools/release-compose.mjs write ${version} in the release notes pull request.`,
  );
  notes(version, sha);
  await requireUnusedVersion(version);
  print('Source', sha);
  print('Use the following commands for the authorized version.');
  print('git tag -a ' + tag + ' ' + sha + ' -m ' + tag);
  print('git push origin refs/tags/' + tag);
  print('After publication, run node tools/core-release.mjs verify ' + tag);
}

/** @param {string} tag @param {string} version */
async function verify(tag, version) {
  const ref = record(api('git/ref/tags/' + tag).object);
  assert.equal(ref.type, 'tag', 'The version must have an annotated tag.');
  const target = record(api('git/tags/' + sourceSha(ref.sha)).object);
  assert.equal(target.type, 'commit');
  const sha = sourceSha(target.sha);
  const runs = results(
    'actions/workflows/release.yml/runs?head_sha=' + sha + '&branch=' + tag,
    'workflow_runs',
  );
  const run = runs
    .map(record)
    .find(
      (item) =>
        item.head_sha === sha &&
        item.head_branch === tag &&
        record(item.head_repository).full_name === repository &&
        item.status === 'completed' &&
        item.conclusion === 'success',
    );
  assert.ok(
    run,
    'Find the publication run. Preserve any fixed tag and tested artifacts when a run fails.',
  );
  const token = await registryToken();
  const index = await readManifest(await manifest(token, version, indexTypes));
  await readManifest(
    await manifest(token, index.digest, indexTypes),
    index.digest,
  );
  const children = nativeImages(index.value);
  for (const { digest } of children)
    await readManifest(await manifest(token, digest, imageTypes), digest);
  const address = image + '@' + index.digest;
  gh([
    'attestation',
    'verify',
    'oci://' + address,
    '--repo',
    repository,
    '--signer-workflow',
    repository + '/.github/workflows/release.yml',
    '--source-digest',
    sha,
    '--source-ref',
    'refs/tags/' + tag,
  ]);
  notes(version, sha);
  print('Source', sha, 'tag', tag, 'workflow', run.html_url);
  print('Verified public image', address, 'and its GitHub provenance.');
  for (const child of children) print(child.arch, child.digest);
  const release = await fetch(
    'https://api.github.com/repos/' + repository + '/releases/tags/' + tag,
    { signal: AbortSignal.timeout(30_000) },
  );
  if (release.status === 404) {
    print('Generate notes and create the GitHub Release after review.');
    print(`node tools/core-release.mjs notes ${tag} ${sha} > release-notes.md`);
    print(
      `gh release create ${tag} --verify-tag --repo ${repository} --notes-file release-notes.md`,
    );
    print(
      'The Release Compose file workflow attaches compose.yaml when the release is published. Run verify again after it.',
    );
  } else {
    assert.equal(release.status, 200, 'Cannot read the GitHub Release.');
    const published = record(await release.json());
    const assets = published.assets;
    assert.ok(Array.isArray(assets));
    assert.ok(
      assets.some((asset) => record(asset).name === assetName),
      `The GitHub Release has no ${assetName}. Rerun the Release Compose file workflow.`,
    );
    print('The GitHub Release with', assetName, 'is at', published.html_url);
  }
  print('Update the install guides from this exact tag and image index.');
  print(
    'For a separately authorized cloud deployment, use this source SHA and image address in core.json.',
  );
}

if (import.meta.main) {
  const [action, tag, sha, ...extra] = process.argv.slice(2);
  assert.ok(
    tag &&
      extra.length === 0 &&
      (action === 'prepare' || action === 'verify'
        ? sha === undefined
        : action === 'notes' && sha),
    'Use node tools/core-release.mjs prepare TAG, verify TAG, or notes TAG SHA.',
  );
  const version = versionFromRef('refs/tags/' + tag);
  if (action === 'prepare') await prepare(tag, version);
  else if (action === 'verify') await verify(tag, version);
  else process.stdout.write(notes(version, sourceSha(sha)));
}
