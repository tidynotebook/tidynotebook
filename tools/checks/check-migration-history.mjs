import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { record, root } from '../workspace.mjs';

const migrations = 'packages/storage-server/migrations';
const journalPath = `${migrations}/meta/_journal.json`;

/** @param {string} text */
function journalEntries(text) {
  const { entries } = record(JSON.parse(text));
  if (!Array.isArray(entries)) throw new Error('Invalid migration journal.');
  return entries;
}

/** @param {string} directory @param {string} base */
export function migrationHistoryFailures(directory, base) {
  /** @param {string[]} args */
  const git = (args) =>
    execFileSync('git', args, { cwd: directory, encoding: 'utf8' });
  const revision = git([
    'rev-parse',
    '--verify',
    '--end-of-options',
    `${base}^{commit}`,
  ]).trim();
  const changed = git([
    'diff',
    '--no-renames',
    '--diff-filter=DMRTUXB',
    '--name-only',
    '-z',
    revision,
    '--',
    `:(glob)${migrations}/*.sql`,
  ])
    .split('\0')
    .filter(Boolean);
  const failures = changed.map(
    (file) => `${file} already exists on main. Add a new migration.`,
  );

  const previous = journalEntries(git(['show', `${revision}:${journalPath}`]));
  const current = journalEntries(
    readFileSync(join(directory, journalPath), 'utf8'),
  );
  if (!isDeepStrictEqual(previous, current.slice(0, previous.length)))
    failures.push(
      `${journalPath} changed an existing entry. Append new entries.`,
    );
  return failures;
}

if (import.meta.main) {
  const base = process.argv[2];
  if (!base || process.argv.length !== 3)
    throw new Error('Specify the main base commit.');
  const failures = migrationHistoryFailures(root, base);
  if (failures.length > 0) {
    process.stderr.write(`${failures.join('\n')}\n`);
    process.exitCode = 1;
  }
}
