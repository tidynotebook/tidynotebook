/**
 * The one version of the app, the plugins, the MCP server and the API.
 *
 * The `version` of the root `package.json` is the source. Each other place
 * names the same number, and a unit test compares them.
 *
 *   node tools/release/app-version.mjs write VERSION    # the release notes PR
 *   node tools/release/app-version.mjs text COMMIT REF  # the image build
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appVersionText } from '../../packages/core/src/app-version.ts';
import { record, root } from '../workspace.mjs';
import { changelogEntries } from './release-notes.mjs';
import { image, versionFromRef } from './core-image.mjs';
import { pinPattern } from './release-compose.mjs';

const number = '\\d+\\.\\d+\\.\\d+';
const manifest = new RegExp(`(?<=^  "version": ")${number}(?=",$)`, 'gm');
const contract = new RegExp(`(?<=^  version: )${number}$`, 'gm');
/** The guide names a release as a tag, as an image or as an example. */
const guide = new RegExp(`(?<=\`|/v|\`v| v|${image}:)${number}`, 'g');

/**
 * The places of the number, with how many times each file names it.
 *
 * @type {readonly { path: string; pattern: RegExp; count: number }[]}
 */
export const places = [
  { path: 'package.json', pattern: manifest, count: 1 },
  {
    path: 'deploy/compose.yaml',
    pattern: pinPattern(),
    count: 2,
  },
  ...[
    'tidy-notebook',
    'tidy-notebook/.antigravity-plugin',
    'claude/tidy-notebook/.claude-plugin',
  ].map((folder) => ({
    path: `integrations/${folder}/plugin.json`,
    pattern: manifest,
    count: 1,
  })),
  { path: 'packages/api-contract/openapi.yaml', pattern: contract, count: 1 },
  { path: 'packages/api-contract/asyncapi.yaml', pattern: contract, count: 1 },
  {
    path: 'packages/api-contract/src/generated/contract.ts',
    pattern: new RegExp(
      `(?<=^export const contractVersion = ')${number}`,
      'gm',
    ),
    count: 1,
  },
  {
    path: 'packages/api-contract/src/generated/openapi.json',
    pattern: new RegExp(`(?<=^    "version": ")${number}(?=",$)`, 'gm'),
    count: 1,
  },
  { path: 'docs/guide/published-images.md', pattern: guide, count: 6 },
  { path: 'docs/guide/encrypted-backups.md', pattern: guide, count: 1 },
];

// The plugins had their own number until the first common release, 0.39.0.
// The Claude directory can follow main, so their files change in the commit
// of that release and not before it.
const lastOwnPluginVersion = { app: '0.38.40', plugin: '0.2.7' };

/** The number that a file must name. @param {string} path @param {string} version */
function expectedIn(path, version) {
  return version === lastOwnPluginVersion.app &&
    path.startsWith('integrations/')
    ? lastOwnPluginVersion.plugin
    : version;
}

const pluginPath = 'integrations/tidy-notebook/plugin.json';

/** Whether the notes that OpenAI shows name the version that they tell about.
 * @param {string} version @param {string} text */
function notesName(version, text) {
  const notes = /"release_notes": "([^"]*)"/.exec(text)?.[1] ?? '';
  return notes.startsWith(`${version}: `) && /: \S/.test(notes);
}

/** @param {string} path */
function read(path) {
  return readFileSync(join(root, path), 'utf8');
}

/** The version number in the text of a root manifest, if it has one.
 * @param {string} text */
export function manifestNumber(text) {
  const { version } = record(JSON.parse(text));
  return typeof version === 'string' ? version : null;
}

/** The version number of the app. */
export function appNumber() {
  const version = manifestNumber(read('package.json'));
  assert.ok(version, 'The root package.json must name the version.');
  return version;
}

/** @param {string} left @param {string} right */
function isNewer(left, right) {
  return left.localeCompare(right, 'en', { numeric: true }) > 0;
}

/**
 * Whether a commit makes a release: it raises the number of its first parent.
 * The commit that gave the app its first number has no number before it, so it
 * is no release.
 *
 * @param {string | null} version
 * @param {string | null} parentVersion
 */
export function makesRelease(version, parentVersion) {
  return (
    version !== null &&
    parentVersion !== null &&
    isNewer(version, parentVersion)
  );
}

/**
 * The version text of an image build.
 *
 * The source decides if the text is that of a release, and not the tag. So the
 * hosted image, which has no tag, and the released image of one commit have
 * the same text. A tag must name the commit that makes its release.
 *
 * @param {{ version: string | null; parentVersion: string | null }} source
 * @param {string} commit
 * @param {string} ref
 */
export function versionOfBuild({ version, parentVersion }, commit, ref) {
  assert.ok(version, 'The root package.json must name the version.');
  const release = makesRelease(version, parentVersion);
  if (ref.startsWith('refs/tags/')) {
    assert.equal(
      versionFromRef(ref),
      version,
      'The release tag must name the version of package.json.',
    );
    assert.ok(
      release,
      `The release tag must be on the commit of main that changes the version to ${version}.`,
    );
  }
  return appVersionText(version, commit, release);
}

/** @param {string[]} args */
function git(args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/** The numbers of a commit and of its first parent, from the local history.
 * @param {string} commit */
function sourceOf(commit) {
  // A shallow clone hides a parent that it does not hold from each command
  // but this one.
  const parent = /^parent ([0-9a-f]{40})$/m.exec(
    git(['cat-file', 'commit', commit]),
  )?.[1];
  if (parent !== undefined) {
    try {
      git(['cat-file', '-e', `${parent}^{commit}`]);
    } catch {
      throw new Error(
        `The first parent ${parent} is missing. Check out at least two commits.`,
      );
    }
  }
  /** @param {string} at */
  const numberAt = (at) => manifestNumber(git(['show', `${at}:package.json`]));
  return {
    version: numberAt(commit),
    parentVersion: parent === undefined ? null : numberAt(parent),
  };
}

/**
 * The places that do not name one version.
 *
 * @param {string} version
 * @param {(path: string) => string} [textOf]
 * @returns {string[]}
 */
export function versionFailures(version, textOf = read) {
  const failures = [];
  for (const { path, pattern, count } of places) {
    const found = textOf(path).match(pattern) ?? [];
    const expected = expectedIn(path, version);
    if (found.length !== count || found.some((one) => one !== expected))
      failures.push(
        `${path} must name ${expected} ${String(count)} time(s), and names: ${found.join(', ') || 'none'}.`,
      );
  }
  if (
    expectedIn(pluginPath, version) === version &&
    !notesName(version, textOf(pluginPath))
  )
    failures.push(
      `release_notes in ${pluginPath} must start with "${version}: " and tell what is new.`,
    );
  const newest = changelogEntries(textOf('CHANGELOG.md')).find(
    (entry) => entry.date !== '',
  );
  if (newest?.version !== version)
    failures.push(
      `The newest dated entry of CHANGELOG.md must be ${version}, and is ${String(newest?.version)}.`,
    );
  return failures;
}

/** The text of a place with a new number.
 * @param {(typeof places)[number]} place @param {string} text @param {string} version */
export function withVersion({ path, pattern, count }, text, version) {
  assert.match(version, /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/);
  assert.equal(
    text.match(pattern)?.length,
    count,
    `${path} must name the version ${String(count)} time(s).`,
  );
  return text.replace(pattern, version);
}

/** @param {string[]} paths */
function format(paths) {
  execFileSync(
    'pnpm',
    ['exec', 'prettier', '--log-level', 'warn', '--write', ...paths],
    { cwd: root, stdio: 'inherit' },
  );
}

/**
 * Writes a version to each place and gives the number of places.
 *
 * The length of the number can change the width of a table, so the files are
 * formatted. package.json names the version that the next run compares with.
 * It is written last, so the command can run again after a failure.
 *
 * @param {string} version
 */
export function writeVersion(
  version,
  files = {
    read,
    /** @param {string} path @param {string} text */
    write: (path, text) => writeFileSync(join(root, path), text),
    format,
  },
) {
  const current = manifestNumber(files.read('package.json')) ?? '';
  assert.ok(
    isNewer(version, current),
    `The new version must be higher than ${current}.`,
  );
  const written = places.map((place) => ({
    path: place.path,
    text: withVersion(place, files.read(place.path), version),
  }));
  const source = written.filter(({ path }) => path === 'package.json');
  const others = written.filter(({ path }) => path !== 'package.json');
  for (const { path, text } of others) files.write(path, text);
  files.format(others.map(({ path }) => path));
  for (const { path, text } of source) files.write(path, text);
  return written.length;
}

if (import.meta.main) {
  const [action, value, ref, ...extra] = process.argv.slice(2);
  if (action === 'text' && value && ref && extra.length === 0) {
    process.stdout.write(`${versionOfBuild(sourceOf(value), value, ref)}\n`);
  } else if (action === 'write' && value && ref === undefined) {
    const count = writeVersion(value);
    process.stdout.write(
      `Wrote ${value} to ${String(count)} files. Two steps are left:\n` +
        `- Give the entry of ${value} in CHANGELOG.md its date.\n` +
        `- Write release_notes in ${pluginPath}. Start them with "${value}: ".\n`,
    );
  } else
    assert.fail(
      'Use node tools/release/app-version.mjs write VERSION or text COMMIT REF.',
    );
}
