import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  fileScores,
  filesOfPart,
  mutationPackages,
  mutationSummary,
} from './mutation.mjs';
import { root } from './workspace.mjs';

/** @param {string[]} states */
const file = (...states) => ({
  mutants: states.map((status) => ({ status })),
});

const report = {
  files: {
    'src/good.ts': file('Killed', 'Timeout', 'Ignored'),
    'src/weak.ts': file('Killed', 'Survived', 'NoCoverage', 'RuntimeError'),
  },
};

await test('the score counts only the mutants that a test can find', () => {
  assert.deepEqual(fileScores(report), [
    { file: 'src/weak.ts', score: { found: 1, missed: 2 } },
    { file: 'src/good.ts', score: { found: 2, missed: 0 } },
  ]);
});

await test('the summary gives the score and the files with missed mutants', () => {
  const summary = mutationSummary('sync', '1/1', report);
  assert.match(summary, /^## packages\/sync: 60\.0%$/m);
  assert.match(summary, /^\| src\/weak\.ts \| 33\.3% \| 2 \|$/m);
  assert.doesNotMatch(summary, /good/);
});

await test('the parts of a package hold each file once', () => {
  const files = [
    { file: 'small.ts', size: 1 },
    { file: 'large.ts', size: 9 },
    { file: 'middle.ts', size: 5 },
  ];
  assert.deepEqual(filesOfPart(files, '1/2'), ['large.ts', 'small.ts']);
  assert.deepEqual(filesOfPart(files, '2/2'), ['middle.ts']);
  assert.throws(() => filesOfPart(files, '3/2'), /index within count/);
  assert.match(
    mutationSummary('markdown', '1/2', report),
    /^## packages\/markdown, part 1\/2: /,
  );
});

await test('the summary names what the run leaves out', () => {
  assert.match(
    mutationSummary('core', '1/1', report),
    /Not changed: src\/workspaces\/icon\.ts\./,
  );
  assert.doesNotMatch(mutationSummary('sync', '1/1', report), /Not /);
});

await test('each file and test that a run leaves out exists', () => {
  for (const [name, { skippedFiles = [], skippedTests = [] }] of Object.entries(
    mutationPackages,
  )) {
    const directory = resolve(root, 'packages', name);
    for (const path of skippedFiles)
      assert.equal(globSync(path, { cwd: directory }).length, 1, path);
    const tests = globSync('src/**/*.test.ts', { cwd: directory })
      .map((path) => readFileSync(resolve(directory, path), 'utf8'))
      .join('\n');
    for (const title of skippedTests)
      assert.ok(tests.includes(`'${title}'`), title);
  }
});
