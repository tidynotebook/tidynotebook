import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  image,
  requireUnusedVersion,
  versionFromRef,
} from './core-release.mjs';
import { record } from '../workspace.mjs';

/** @param {unknown} value */
function imageDigest(value) {
  assert.ok(typeof value === 'string' && /^sha256:[a-f0-9]{64}$/.test(value));
  return value;
}

const version = versionFromRef(process.env.GITHUB_REF ?? '');
const amd64 = imageDigest(process.env.AMD64_DIGEST);
const arm64 = imageDigest(process.env.ARM64_DIGEST);
assert.notEqual(amd64, arm64);
assert.ok(process.env.RUNNER_TEMP && process.env.GITHUB_OUTPUT);
const metadata = join(process.env.RUNNER_TEMP, 'core-index.json');

await requireUnusedVersion(version);
execFileSync(
  'docker',
  [
    'buildx',
    'imagetools',
    'create',
    '--tag',
    `${image}:${version}`,
    '--metadata-file',
    metadata,
    `${image}@${amd64}`,
    `${image}@${arm64}`,
  ],
  { stdio: 'inherit', timeout: 90_000 },
);

const result = record(JSON.parse(readFileSync(metadata, 'utf8')));
const digest = imageDigest(record(result['containerimage.descriptor']).digest);
appendFileSync(process.env.GITHUB_OUTPUT, `digest=${digest}\n`);
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `Core image: \`${image}:${version}\`\n\nDigest: \`${image}@${digest}\`\n`,
  );
