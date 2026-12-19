/**
 * Dependency lists of React hooks.
 *
 * A changed dependency list changes when an effect runs, so the violations
 * that existed before this check stay until a person or an agent understands
 * each effect. `tools/effect-dependencies-allow.json` records them by file and
 * message, with no line number. A violation outside the list fails, and so
 * does an entry that no longer holds, so the list can only shrink. `--prune`
 * removes the entries that no longer hold. It never adds one.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { record, root } from './workspace.mjs';

export const allowFile = 'tools/effect-dependencies-allow.json';

/** @typedef {{ file: string; match: string; count: number }} Entry */
/** @typedef {Entry & { lines: number[] }} Violation */

/**
 * The violations in the JSON report of oxlint, one entry for each file and
 * message.
 *
 * @param {unknown} report
 * @returns {Violation[]}
 */
export function violations(report) {
  const { diagnostics } = record(report);
  if (!Array.isArray(diagnostics))
    throw new Error('oxlint gave no list of diagnostics.');
  /** @type {Map<string, Violation>} */
  const found = new Map();
  for (const item of diagnostics.map(record)) {
    const { filename, message, labels } = item;
    if (typeof filename !== 'string' || typeof message !== 'string')
      throw new Error('oxlint gave a diagnostic with no file or message.');
    const span = record(
      record(Array.isArray(labels) ? labels[0] : undefined).span,
    );
    const key = `${filename}\0${message}`;
    const entry = found.get(key) ?? {
      file: filename,
      match: message,
      count: 0,
      lines: [],
    };
    entry.count += 1;
    entry.lines.push(Number(span.line));
    found.set(key, entry);
  }
  return [...found.values()];
}

/**
 * Reads the recorded violations.
 *
 * @param {unknown} data
 * @returns {Entry[]}
 */
export function allowedEntries(data) {
  const { allow } = record(data);
  if (!Array.isArray(allow))
    throw new Error(`${allowFile} needs an "allow" array.`);
  return allow.map(record).map(({ file, match, count = 1 }) => {
    if (
      typeof file !== 'string' ||
      typeof match !== 'string' ||
      typeof count !== 'number' ||
      !Number.isSafeInteger(count) ||
      count < 1
    )
      throw new Error(
        `Each entry of ${allowFile} needs a file, a match and a positive count.`,
      );
    return { file, match, count };
  });
}

/**
 * Compares the violations with the recorded ones.
 *
 * @param {readonly Violation[]} found
 * @param {readonly Entry[]} allowed
 * @returns {{ failures: string[]; stale: string[]; kept: Entry[] }}
 */
export function compare(found, allowed) {
  /** @param {Entry} one @param {Entry} other */
  const same = (one, other) =>
    one.file === other.file && one.match === other.match;
  const failures = found
    .filter(
      (item) =>
        item.count > (allowed.find((entry) => same(entry, item))?.count ?? 0),
    )
    .map((item) => `${item.file}:${item.lines.join(',')}: ${item.match}`);
  /** @type {string[]} */
  const stale = [];
  /** @type {Entry[]} */
  const kept = [];
  for (const entry of allowed) {
    const count = Math.min(
      entry.count,
      found.find((item) => same(entry, item))?.count ?? 0,
    );
    if (count < entry.count) stale.push(`${entry.file}: ${entry.match}`);
    if (count > 0) kept.push({ ...entry, count });
  }
  return { failures, stale, kept };
}

/** @param {readonly string[]} args */
export function main(args) {
  const lint = spawnSync(
    'oxlint',
    ['-A', 'all', '-D', 'react/exhaustive-deps', '-f', 'json'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  if (lint.error) throw lint.error;
  const file = resolve(root, allowFile);
  const data = record(JSON.parse(readFileSync(file, 'utf8')));
  const { failures, stale, kept } = compare(
    violations(JSON.parse(lint.stdout)),
    allowedEntries(data),
  );
  if (args.includes('--prune')) {
    data.allow = kept.map(({ count, ...entry }) =>
      count === 1 ? entry : { ...entry, count },
    );
    writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  } else if (stale.length > 0)
    failures.push(
      ...stale.map(
        (line) =>
          `${line} (fixed: run node tools/check-effect-dependencies.mjs --prune)`,
      ),
    );
  if (failures.length > 0) {
    process.stderr.write(
      [
        'Effect dependency check failed:',
        ...failures.map((line) => `  ${line}`),
        `Correct the dependency list. Do not add an entry to ${allowFile}.`,
      ].join('\n') + '\n',
    );
    return 1;
  }
  process.stdout.write(
    `Effect dependencies: ${kept.reduce((sum, entry) => sum + entry.count, 0)} recorded violations, none new.\n`,
  );
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
