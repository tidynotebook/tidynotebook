/**
 * Lint rules with a baseline.
 *
 * `tools/checks/lint-baseline.oxlintrc.json` holds the rules that the code did not
 * meet when they came in: the dependency lists of React hooks, the length and
 * the branch count of a function, and the length of a file.
 * `tools/checks/lint-baseline.json` records each violation by rule, file and
 * function or message, with no line number. A size rule also records the size.
 *
 * A violation outside the list fails, and so does a recorded one that grew. An
 * entry that no longer holds, or whose code is now smaller, fails until
 * `--prune` removes it or lowers its size. `--prune` never adds an entry and
 * never raises a size, so the list can only shrink.
 *
 * A changed dependency list changes when an effect runs. Understand the effect
 * before you correct one.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import process from 'node:process';
import { record, root } from '../workspace.mjs';

export const baselineFile = 'tools/checks/lint-baseline.json';
const configFile = 'tools/checks/lint-baseline.oxlintrc.json';
const sizeRules = new Set([
  'complexity',
  'max-lines',
  'max-lines-per-function',
]);

/**
 * `size` is absent for a rule that measures nothing. Two violations with the
 * same rule, file and match are two entries.
 *
 * @typedef {{ rule: string; file: string; match: string; size?: number }} Entry
 */
/** @typedef {Entry & { line: number }} Violation */

/**
 * The violations in the JSON report of oxlint.
 *
 * @param {unknown} report
 * @returns {Violation[]}
 */
export function violations(report) {
  const { diagnostics } = record(report);
  if (!Array.isArray(diagnostics))
    throw new Error('oxlint gave no list of diagnostics.');
  return diagnostics.map(record).map(({ code, filename, message, labels }) => {
    if (
      typeof code !== 'string' ||
      typeof filename !== 'string' ||
      typeof message !== 'string'
    )
      throw new Error(
        'oxlint gave a diagnostic with no rule, file or message.',
      );
    const rule = /\((.+)\)$/.exec(code)?.[1] ?? code;
    const span = record(
      record(Array.isArray(labels) ? labels[0] : undefined).span,
    );
    const found = { rule, file: filename, line: Number(span.line) };
    if (!sizeRules.has(rule)) return { ...found, match: message };
    const [, match, size] =
      /^(?:The )?(.+) has (?:a complexity of |too many lines \()(\d+)/.exec(
        message,
      ) ?? [];
    if (match === undefined)
      throw new Error(`oxlint gave no size for ${rule}: ${message}`);
    return { ...found, match, size: Number(size) };
  });
}

/**
 * Reads the recorded violations.
 *
 * @param {unknown} data
 * @returns {Entry[]}
 */
export function recordedEntries(data) {
  const { entries } = record(data);
  if (!Array.isArray(entries))
    throw new Error(`${baselineFile} needs an "entries" array.`);
  return entries.map(record).map(({ rule, file, match, size }) => {
    if (
      typeof rule !== 'string' ||
      typeof file !== 'string' ||
      typeof match !== 'string'
    )
      throw new Error(
        `Each entry of ${baselineFile} needs a rule, a file and a match.`,
      );
    if (!sizeRules.has(rule)) return { rule, file, match };
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1)
      throw new Error(`An entry of ${rule} in ${baselineFile} needs a size.`);
    return { rule, file, match, size };
  });
}

/**
 * Entries with the same rule, file and match, the largest first.
 *
 * @template {Entry} T
 * @param {readonly T[]} entries
 */
function grouped(entries) {
  return Map.groupBy(
    entries.toSorted((one, other) => (other.size ?? 1) - (one.size ?? 1)),
    ({ rule, file, match }) => JSON.stringify([rule, file, match]),
  );
}

/**
 * The order in the baseline does not depend on the size, so that a smaller
 * size changes one line.
 *
 * @param {Entry} one
 * @param {Entry} other
 */
function byPlace(one, other) {
  const [first, second] = [one, other].map(({ file, rule, match }) =>
    [file, rule, match].join('\0'),
  );
  if (first === second) return (other.size ?? 1) - (one.size ?? 1);
  return String(first) < String(second) ? -1 : 1;
}

/** @param {readonly Entry[]} entries */
const sizes = (entries) => entries.map(({ size }) => size ?? 1);

/** @param {Entry} entry */
const name = ({ rule, match }) => `${rule}: ${match}`;

/**
 * Compares the violations with the recorded ones. Anonymous functions of one
 * file have the same match, so the comparison is by order of size.
 *
 * @param {readonly Violation[]} found
 * @param {readonly Entry[]} recorded
 * @returns {{ failures: string[]; stale: string[]; kept: Entry[] }}
 */
export function compare(found, recorded) {
  const foundGroups = grouped(found);
  const recordedGroups = grouped(recorded);
  /** @type {string[]} */
  const failures = [];
  for (const [key, items] of foundGroups) {
    const allowed = sizes(recordedGroups.get(key) ?? []);
    const [first] = items;
    if (
      first === undefined ||
      sizes(items).every((size, index) => size <= (allowed[index] ?? 0))
    )
      continue;
    const measured =
      first.size === undefined
        ? ''
        : `: ${sizes(items).join(', ')} (recorded: ${allowed.join(', ') || 'none'})`;
    failures.push(
      `${first.file}:${items.map(({ line }) => line).join(',')}: ${name(first)}${measured}`,
    );
  }
  /** @type {string[]} */
  const stale = [];
  /** @type {Entry[]} */
  const kept = [];
  for (const [key, entries] of recordedGroups) {
    const present = sizes(foundGroups.get(key) ?? []);
    for (const [index, entry] of entries.entries()) {
      const size = Math.min(entry.size ?? 1, present[index] ?? 0);
      if (size < (entry.size ?? 1)) stale.push(`${entry.file}: ${name(entry)}`);
      if (size > 0)
        kept.push(entry.size === undefined ? entry : { ...entry, size });
    }
  }
  return { failures, stale, kept: kept.toSorted(byPlace) };
}

/** @param {string} directory @param {boolean} prune */
export function checkLintBaseline(directory, prune) {
  const lint = spawnSync('oxlint', ['-c', configFile, '-f', 'json'], {
    cwd: directory,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (lint.error) throw lint.error;
  const file = join(directory, baselineFile);
  const data = record(JSON.parse(readFileSync(file, 'utf8')));
  const { failures, stale, kept } = compare(
    violations(JSON.parse(lint.stdout)),
    recordedEntries(data),
  );
  if (prune) {
    data.entries = kept;
    writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  } else
    failures.push(
      ...stale.map(
        (line) => `${line} (corrected or smaller: run the check with --prune)`,
      ),
    );
  if (failures.length > 0) {
    process.stderr.write(
      [
        'Lint baseline check failed:',
        ...failures.map((line) => `  ${line}`),
        `Correct the code. Do not add an entry to ${baselineFile} and do not raise a size.`,
        'If you only moved or renamed recorded code, change the file or the match of its entry.',
      ].join('\n') + '\n',
    );
    return 1;
  }
  process.stdout.write(
    `Lint baseline: ${kept.length} recorded violations, none new and none larger.\n`,
  );
  return 0;
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: { prune: { type: 'boolean' }, root: { type: 'string' } },
  });
  process.exitCode = checkLintBaseline(
    resolve(values.root ?? root),
    values.prune === true,
  );
}
