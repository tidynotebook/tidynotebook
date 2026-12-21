import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compare,
  recordedEntries,
  violations,
} from './check-lint-baseline.mjs';

const missing = "React Hook useEffect has a missing dependency: 'a'";

/** @param {string} filename @param {number} line */
const effect = (filename, line) => ({
  code: 'react-hooks(exhaustive-deps)',
  filename,
  message: missing,
  labels: [{ span: { line } }],
});
/** @param {string} name @param {number} size @param {number} [line] */
const long = (name, size, line = 1) => ({
  code: 'eslint(max-lines-per-function)',
  filename: 'a.ts',
  message: `The ${name} has too many lines (${size}). Maximum allowed is 150.`,
  labels: [{ span: { line } }],
});
/** @param {string} match @param {number} size */
const recordedLong = (match, size) => ({
  rule: 'max-lines-per-function',
  file: 'a.ts',
  match,
  size,
});
/** @param {string} file */
const recordedEffect = (file) => ({
  rule: 'exhaustive-deps',
  file,
  match: missing,
});
/** @param {readonly unknown[]} diagnostics */
const report = (...diagnostics) => violations({ diagnostics });

await test('the report gives the size of a size rule and the message of another rule', () => {
  assert.deepEqual(
    report(
      effect('a.tsx', 4),
      long('function `f`', 200, 7),
      {
        code: 'eslint(complexity)',
        filename: 'a.ts',
        message:
          'async function `f` has a complexity of 30. Maximum allowed is 25.',
        labels: [{ span: { line: 7 } }],
      },
      {
        code: 'eslint(max-lines)',
        filename: 'a.ts',
        message: 'File has too many lines (900).',
        labels: [{ span: { line: 900 } }],
      },
    ),
    [
      { ...recordedEffect('a.tsx'), line: 4 },
      { ...recordedLong('function `f`', 200), line: 7 },
      {
        rule: 'complexity',
        file: 'a.ts',
        match: 'async function `f`',
        size: 30,
        line: 7,
      },
      { rule: 'max-lines', file: 'a.ts', match: 'File', size: 900, line: 900 },
    ],
  );
  assert.throws(() => violations({}), /no list of diagnostics/);
  assert.throws(
    () => report({ ...long('function', 200), message: 'Too long.' }),
    /no size/,
  );
});

await test('a recorded violation passes on another line', () => {
  const recorded = [recordedLong('function `f`', 200), recordedEffect('a.tsx')];
  assert.deepEqual(
    compare(
      report(effect('a.tsx', 70), long('function `f`', 200, 9)),
      recorded,
    ),
    { failures: [], stale: [], kept: recorded },
  );
});

await test('a new violation fails, also next to an equal recorded one', () => {
  assert.deepEqual(
    compare(
      report(
        effect('a.tsx', 4),
        effect('a.tsx', 9),
        effect('b.tsx', 2),
        long('function `f`', 151, 3),
      ),
      [recordedEffect('a.tsx')],
    ).failures.toSorted(),
    [
      'a.ts:3: max-lines-per-function: function `f`: 151 (recorded: none)',
      `a.tsx:4,9: exhaustive-deps: ${missing}`,
      `b.tsx:2: exhaustive-deps: ${missing}`,
    ],
  );
});

await test('a larger violation fails, also when an anonymous one shrinks', () => {
  assert.deepEqual(
    compare(report(long('function', 260, 3), long('function', 240, 8)), [
      recordedLong('function', 300),
      recordedLong('function', 200),
    ]).failures,
    [
      'a.ts:3,8: max-lines-per-function: function: 260, 240 (recorded: 300, 200)',
    ],
  );
});

await test('a corrected or smaller violation shrinks the list', () => {
  const result = compare(
    report(effect('a.tsx', 4), long('function `f`', 180)),
    [
      recordedEffect('a.tsx'),
      recordedEffect('a.tsx'),
      recordedLong('function `f`', 200),
      recordedLong('function `g`', 200),
    ],
  );
  assert.deepEqual(result.failures, []);
  assert.deepEqual(result.stale.toSorted(), [
    'a.ts: max-lines-per-function: function `f`',
    'a.ts: max-lines-per-function: function `g`',
    `a.tsx: exhaustive-deps: ${missing}`,
  ]);
  assert.deepEqual(result.kept, [
    recordedLong('function `f`', 180),
    recordedEffect('a.tsx'),
  ]);
});

await test('an entry needs a rule, a file, a match and the size of a size rule', () => {
  const entries = [recordedEffect('a.tsx'), recordedLong('function', 200)];
  assert.deepEqual(recordedEntries({ entries }), entries);
  assert.throws(() => recordedEntries({ entries: [{}] }), /needs a rule/);
  for (const size of [undefined, 0, 1.5])
    assert.throws(
      () => recordedEntries({ entries: [{ ...entries[1], size }] }),
      /needs a size/,
    );
  assert.throws(() => recordedEntries({}), /"entries" array/);
});
