import assert from 'node:assert/strict';
import {
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  readFileSync,
  copyFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  fileOverhead,
  junitSeconds,
  selectedTests,
  testFiles,
} from './run-tests.mjs';
import { record, root } from '../workspace.mjs';

const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => key !== 'NODE_TEST_CONTEXT'),
);

await test('unit patterns select each test file once across three shards', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'unit-patterns-'));
  try {
    const selected = [
      'apps/web/src/a.test.ts',
      'packages/core/src/deep/b.test.ts',
      'tools/checks/a.test.mjs',
      'tools/local/b.test.ts',
      'tools/sdk-codegen/src/deep/c.test.ts',
    ];
    const excluded = [
      'apps/web/dist/a.test.ts',
      'packages/core/dist/a.test.ts',
      'tools/a.test.mjs',
      'tools/local/fixture/a.test.ts',
    ];
    for (const file of [...selected, ...excluded]) {
      mkdirSync(dirname(join(directory, file)), { recursive: true });
      writeFileSync(join(directory, file), '');
    }
    const files = testFiles(directory);
    assert.deepEqual(files, [...selected].sort());
    const seen = [];
    for (let index = 1; index <= 3; index++)
      seen.push(...selectedTests(files, `${index}/3`, {}));
    assert.deepEqual(seen.sort(), [...selected].sort());
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

await test('scheduling balances measured seconds and covers every file once', () => {
  const seconds = {
    'packages/core/src/slow.test.ts': 60,
    'packages/core/src/mid.test.ts': 30,
    'packages/core/src/mid-two.test.ts': 30,
  };
  const files = [
    'packages/core/src/a.test.ts',
    'packages/core/src/slow.test.ts',
    'packages/core/src/b.test.ts',
    'packages/core/src/mid.test.ts',
    'packages/core/src/mid-two.test.ts',
    'packages/core/src/c.test.ts',
  ];
  assert.deepEqual(selectedTests(files, undefined, seconds).slice(0, 3), [
    'packages/core/src/slow.test.ts',
    'packages/core/src/mid-two.test.ts',
    'packages/core/src/mid.test.ts',
  ]);
  const seen = [];
  for (let index = 1; index <= 2; index++)
    seen.push(...selectedTests(files, `${index}/2`, seconds));
  assert.deepEqual(seen.sort(), [...files].sort());
  assert.deepEqual(selectedTests(files, '1/2', seconds), [
    'packages/core/src/slow.test.ts',
    'packages/core/src/a.test.ts',
    'packages/core/src/c.test.ts',
  ]);
  assert.deepEqual(selectedTests(files, '2/2', seconds), [
    'packages/core/src/mid-two.test.ts',
    'packages/core/src/mid.test.ts',
    'packages/core/src/b.test.ts',
  ]);
  assert.deepEqual(selectedTests(files, '7/7', seconds), []);
  for (const shard of [
    '0/4',
    '5/4',
    '1/0',
    'x',
    '1/2/3',
    '9007199254740992/9007199254740992',
  ])
    assert.throws(() => selectedTests(files, shard, seconds));
});

await test('measured timings name existing test files', () => {
  const timings = record(
    JSON.parse(
      readFileSync(new URL('test-timings.json', import.meta.url), 'utf8'),
    ),
  );
  const files = new Set(testFiles());
  for (const name of Object.keys(record(timings.unit)))
    assert.ok(files.has(name), `${name} is not a unit test file`);
});

await test('JUnit seconds add the file overhead to each top-level test', () => {
  const report = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<testsuites>',
    `\t<testcase name="a" time="2.000000" classname="test" file="${join(root, 'tools/a.test.mjs')}"/>`,
    '\t<testsuite name="b" time="3.000000" tests="2">',
    `\t\t<testcase name="b1" time="1.000000" classname="test" file="${join(root, 'tools/a.test.mjs')}"/>`,
    `\t\t<testcase name="b2" time="2.000000" classname="test" file="${join(root, 'tools/a.test.mjs')}"/>`,
    '\t</testsuite>',
    `\t<testcase name="c" time="0.010000" classname="test" file="${join(root, 'tools/c.test.mjs')}"/>`,
    '</testsuites>',
  ].join('\n');
  assert.deepEqual(junitSeconds(report), {
    'tools/a.test.mjs': 5 + fileOverhead,
  });
});

await test('unit command propagates failure and keeps coverage configurable', () => {
  const directory = mkdtempSync(join(tmpdir(), 'unit-runner-'));
  try {
    mkdirSync(join(directory, 'tools/ci'), { recursive: true });
    for (const name of [
      'tools/ci/run-tests.mjs',
      'tools/node-version.mjs',
      'tools/workspace.mjs',
      'tools/ci/test-timings.json',
      'node-test.config.json',
      '.node-version',
    ])
      copyFileSync(
        new URL(`../../${name}`, import.meta.url),
        join(directory, name),
      );
    writeFileSync(join(directory, 'tools/tsx-hook.mjs'), '');
    const file = join(directory, 'tools/ci/fixture.test.mjs');
    writeFileSync(
      file,
      "import test from 'node:test'; test('fixture', () => {});",
    );
    for (const coverage of ['on', 'off']) {
      const result = spawnSync(
        process.execPath,
        ['tools/ci/run-tests.mjs', 'unit'],
        {
          cwd: directory,
          env: { ...env, TIDYNOTEBOOK_COVERAGE: coverage },
          encoding: 'utf8',
        },
      );
      assert.equal(result.status, 0, result.stderr);
      assert.equal(
        result.stdout.includes('coverage report'),
        coverage === 'on',
        result.stdout,
      );
    }
    const report = join(directory, 'report.xml');
    const reported = spawnSync(
      process.execPath,
      ['tools/ci/run-tests.mjs', 'unit'],
      {
        cwd: directory,
        env: {
          ...env,
          TIDYNOTEBOOK_COVERAGE: 'off',
          TIDYNOTEBOOK_TEST_REPORT: report,
        },
        encoding: 'utf8',
      },
    );
    assert.equal(reported.status, 0, reported.stderr);
    assert.match(reported.stdout, /fixture/);
    assert.match(
      readFileSync(report, 'utf8'),
      /<testcase name="fixture"[^>]*fixture\.test\.mjs/,
    );
    const printed = spawnSync(
      process.execPath,
      ['tools/ci/run-tests.mjs', 'timings', 'unit', '--print', report],
      { cwd: directory, env, encoding: 'utf8' },
    );
    assert.equal(printed.status, 0, printed.stderr);
    assert.deepEqual(JSON.parse(printed.stdout), {});
    writeFileSync(file, "throw new Error('deliberate unit failure');");
    const failure = spawnSync(
      process.execPath,
      ['tools/ci/run-tests.mjs', 'unit'],
      { cwd: directory, env, encoding: 'utf8' },
    );
    assert.equal(failure.status, 1, failure.stdout + failure.stderr);
    assert.match(failure.stdout + failure.stderr, /deliberate unit failure/);
    for (const args of [
      ['other'],
      ['timings', 'unit'],
      ['integration'],
      ['unit', '--shard=x'],
      ['unit', '--shard=1/4', '--shard=2/4'],
    ])
      assert.notEqual(
        spawnSync(process.execPath, ['tools/ci/run-tests.mjs', ...args], {
          cwd: directory,
          env,
          encoding: 'utf8',
        }).status,
        0,
      );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
