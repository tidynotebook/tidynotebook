import assert from 'node:assert/strict';
import test from 'node:test';
import {
  allowedEntries,
  compare,
  violations,
} from './check-effect-dependencies.mjs';

/** @param {string} filename @param {string} message @param {number} line */
const diagnostic = (filename, message, line) => ({
  filename,
  message,
  labels: [{ span: { line } }],
});
const missing = "React Hook useEffect has a missing dependency: 'a'";

await test('the report gives one entry for each file and message', () => {
  assert.deepEqual(
    violations({
      diagnostics: [
        diagnostic('a.tsx', missing, 4),
        diagnostic('a.tsx', missing, 9),
        diagnostic('b.tsx', missing, 4),
      ],
    }),
    [
      { file: 'a.tsx', match: missing, count: 2, lines: [4, 9] },
      { file: 'b.tsx', match: missing, count: 1, lines: [4] },
    ],
  );
  assert.throws(() => violations({}), /no list of diagnostics/);
});

await test('a recorded violation passes on another line', () => {
  const found = violations({ diagnostics: [diagnostic('a.tsx', missing, 70)] });
  const allowed = [{ file: 'a.tsx', match: missing, count: 1 }];
  assert.deepEqual(compare(found, allowed), {
    failures: [],
    stale: [],
    kept: allowed,
  });
});

await test('a new violation fails, also next to an equal recorded one', () => {
  const found = violations({
    diagnostics: [
      diagnostic('a.tsx', missing, 4),
      diagnostic('a.tsx', missing, 9),
      diagnostic('b.tsx', missing, 2),
    ],
  });
  assert.deepEqual(
    compare(found, [{ file: 'a.tsx', match: missing, count: 1 }]).failures,
    [`a.tsx:4,9: ${missing}`, `b.tsx:2: ${missing}`],
  );
});

await test('a corrected violation leaves the list', () => {
  const found = violations({ diagnostics: [diagnostic('a.tsx', missing, 4)] });
  const result = compare(found, [
    { file: 'a.tsx', match: missing, count: 2 },
    { file: 'b.tsx', match: missing, count: 1 },
  ]);
  assert.deepEqual(result.stale, [`a.tsx: ${missing}`, `b.tsx: ${missing}`]);
  assert.deepEqual(result.kept, [{ file: 'a.tsx', match: missing, count: 1 }]);
});

await test('an entry needs a file, a match and a positive count', () => {
  assert.deepEqual(
    allowedEntries({ allow: [{ file: 'a.tsx', match: missing }] }),
    [{ file: 'a.tsx', match: missing, count: 1 }],
  );
  for (const entry of [{}, { file: 'a' }, { file: 'a', match: 'b', count: 0 }])
    assert.throws(() => allowedEntries({ allow: [entry] }), /needs a file/);
  assert.throws(() => allowedEntries({}), /"allow" array/);
});
