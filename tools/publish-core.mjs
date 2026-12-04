import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  image,
  readFixedTag,
  sourceImageAnnotation,
  versionFromRef,
} from './core-release.mjs';
import { record } from './workspace.mjs';

/** @param {unknown} value */
function imageDigest(value) {
  assert.ok(typeof value === 'string' && /^sha256:[a-f0-9]{64}$/.test(value));
  return value;
}

/** @param {string[]} args */
function publish(args) {
  execFileSync('docker', ['buildx', 'imagetools', 'create', ...args], {
    stdio: 'inherit',
    timeout: 90_000,
  });
}

const version = versionFromRef(process.env.GITHUB_REF ?? '');
const amd64 = imageDigest(process.env.AMD64_DIGEST);
const arm64 = imageDigest(process.env.ARM64_DIGEST);
const sourceDigest = imageDigest(process.env.SOURCE_DIGEST);
assert.equal(new Set([amd64, arm64, sourceDigest]).size, 3);
assert.ok(process.env.RUNNER_TEMP && process.env.GITHUB_OUTPUT);
const metadata = join(process.env.RUNNER_TEMP, 'core-index.json');

const sourceTag = version + '-source';
const sourceRef = image + '@' + sourceDigest;
const [existingImage, existingSource] = await Promise.all([
  readFixedTag(version),
  readFixedTag(sourceTag),
]);
assert.equal(existingImage, null, 'Fixed image versions cannot be replaced.');
if (existingSource === null) {
  publish([
    '--prefer-index=false',
    '--tag',
    image + ':' + sourceTag,
    sourceRef,
  ]);
}
const publishedSource = existingSource ?? (await readFixedTag(sourceTag));
assert.equal(
  publishedSource?.digest,
  sourceDigest,
  'The source tag must resolve to the built source image.',
);

publish([
  '--tag',
  `${image}:${version}`,
  '--metadata-file',
  metadata,
  '--annotation',
  `index:${sourceImageAnnotation}=${sourceRef}`,
  `${image}@${amd64}`,
  `${image}@${arm64}`,
]);

const result = record(JSON.parse(readFileSync(metadata, 'utf8')));
const digest = imageDigest(record(result['containerimage.descriptor']).digest);
appendFileSync(process.env.GITHUB_OUTPUT, `digest=${digest}\n`);
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `Core image: \`${image}:${version}\`\n\nDigest: \`${image}@${digest}\`\n\nSource image: \`${sourceRef}\`\n`,
  );
