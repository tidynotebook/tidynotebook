import assert from 'node:assert/strict';
import test from 'node:test';
import {
  coverageProblems,
  loweredNumbers,
  mergeReports,
  packageCoverage,
  packageOf,
  raisedBaseline,
  runnableLines,
} from './coverage.mjs';

/** @param {string} file @param {number[]} hits */
const report = (file, hits) =>
  [
    `SF:${file}`,
    ...hits.map((count, index) => `DA:${index + 1},${count}`),
    'end_of_record',
  ].join('\n');

await test('a line is covered when one shard covers it', () => {
  const lines = mergeReports([
    report('packages/a/src/one.ts', [1, 0, 0]),
    report('packages/a/src/one.ts', [0, 4, 0]),
  ]);
  assert.deepEqual(
    [...(lines.get('packages/a/src/one.ts') ?? [])],
    [
      [1, true],
      [2, true],
      [3, false],
    ],
  );
});

await test('a file that no test loads counts as open', () => {
  const coverage = packageCoverage(
    mergeReports([report('packages/a/src/one.ts', [1, 1, 1])]),
    ['packages/a/src/one.ts', 'packages/a/src/two.ts'],
    () => 'export const two = 2;\n',
  );
  assert.deepEqual(coverage, {
    'packages/a': {
      percent: 75,
      files: [{ file: 'packages/a/src/two.ts', open: 1 }],
    },
  });
});

await test('a file that holds only types has no lines that run', () => {
  assert.equal(
    runnableLines(
      'a.ts',
      '/** A row. */\nexport type Row = {\n  id: string;\n};\n',
    ),
    0,
  );
  assert.equal(runnableLines('a.ts', '// Why.\nexport const a = 1;\n'), 1);
});

await test('only the source of a package is measured', () => {
  assert.equal(packageOf('packages/a/src/one.ts'), 'packages/a');
  assert.equal(packageOf('apps/b/src/deep/two.tsx'), 'apps/b');
  for (const file of [
    'packages/a/src/one.test.ts',
    'packages/a/src/generated/client.ts',
    'packages/a/test-data/fake.ts',
    'packages/a/src/style.css',
    'tools/ci/coverage.mjs',
  ])
    assert.equal(packageOf(file), undefined, file);
});

const current = {
  'packages/a': {
    percent: 79.9,
    files: [{ file: 'packages/a/src/one.ts', open: 12 }],
  },
};

await test('a package below its recorded number fails and names the open file', () => {
  assert.deepEqual(coverageProblems(current, { 'packages/a': 79.9 }), []);
  assert.deepEqual(coverageProblems(current, { 'packages/a': 80 }), []);
  const [problem] = coverageProblems(current, { 'packages/a': 80.1 });
  assert.match(problem ?? '', /covers 79\.9%.*80\.1% is recorded/);
  assert.match(problem ?? '', /packages\/a\/src\/one\.ts: 12 lines/);
  assert.match(
    coverageProblems(current, {})[0] ?? '',
    /has no recorded number/,
  );
});

await test('the recorded numbers only go up', () => {
  assert.deepEqual(raisedBaseline(current, { 'packages/a': 80 }), {
    'packages/a': 80,
  });
  assert.deepEqual(
    raisedBaseline(current, { 'packages/a': 70, 'packages/gone': 50 }),
    { 'packages/a': 79.9 },
  );
  const main = { 'packages/a': 80, 'packages/gone': 50 };
  assert.equal(loweredNumbers({ 'packages/a': 70 }, main, current).length, 1);
  assert.deepEqual(loweredNumbers({ 'packages/a': 80 }, main, current), []);
});
