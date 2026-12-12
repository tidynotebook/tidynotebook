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
import { record, root } from './workspace.mjs';

const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => key !== 'NODE_TEST_CONTEXT'),
);

await test('unit patterns select each test file once across three shards', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'unit-patterns-'));
  try {
    const selected = [
      'apps/web/src/a.test.ts',
      'packages/core/src/deep/b.test.ts',
      'tools/a.test.mjs',
      'tools/b.test.ts',
      'tools/sdk-codegen/src/deep/c.test.ts',
    ];
    const excluded = [
      'tests/integration/a.test.ts',
      'tests/browser/a.test.ts',
      'tests/image/a.test.ts',
      'apps/web/dist/a.test.ts',
      'packages/core/dist/a.test.ts',
      'tools/fixture/a.test.ts',
    ];
    for (const file of [...selected, ...excluded]) {
      mkdirSync(dirname(join(directory, file)), { recursive: true });
      writeFileSync(join(directory, file), '');
    }
    const files = await testFiles('unit', directory);
    assert.deepEqual(files, [...selected].sort());
    const seen = [];
    for (let index = 1; index <= 3; index++)
      seen.push(...selectedTests(files, `${index}/3`, 'unit', {}));
    assert.deepEqual(seen.sort(), [...selected].sort());
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

await test('scheduling balances measured seconds and covers every file once', () => {
  const seconds = {
    'tests/integration/slow.test.ts': 60,
    'tests/integration/mid.test.ts': 30,
    'tests/integration/mid-two.test.ts': 30,
  };
  const files = [
    'tests/integration/a.test.ts',
    'tests/integration/slow.test.ts',
    'tests/integration/b.test.ts',
    'tests/integration/mid.test.ts',
    'tests/integration/mid-two.test.ts',
    'tests/integration/c.test.ts',
  ];
  assert.deepEqual(
    selectedTests(files, undefined, 'integration', seconds).slice(0, 3),
    [
      'tests/integration/slow.test.ts',
      'tests/integration/mid-two.test.ts',
      'tests/integration/mid.test.ts',
    ],
  );
  const seen = [];
  for (let index = 1; index <= 2; index++)
    seen.push(...selectedTests(files, `${index}/2`, 'integration', seconds));
  assert.deepEqual(seen.sort(), [...files].sort());
  assert.deepEqual(selectedTests(files, '1/2', 'integration', seconds), [
    'tests/integration/slow.test.ts',
    'tests/integration/a.test.ts',
    'tests/integration/c.test.ts',
  ]);
  assert.deepEqual(selectedTests(files, '2/2', 'integration', seconds), [
    'tests/integration/mid-two.test.ts',
    'tests/integration/mid.test.ts',
    'tests/integration/b.test.ts',
  ]);
  assert.deepEqual(selectedTests(files, '7/7', 'integration', seconds), []);
  for (const shard of [
    '0/4',
    '5/4',
    '1/0',
    'x',
    '1/2/3',
    '9007199254740992/9007199254740992',
  ])
    assert.throws(() => selectedTests(files, shard, 'integration', seconds));
});

await test('measured timings name existing test files', async () => {
  const timings = record(
    JSON.parse(
      readFileSync(new URL('test-timings.json', import.meta.url), 'utf8'),
    ),
  );
  for (const kind of /** @type {const} */ (['unit', 'integration'])) {
    const files = new Set(await testFiles(kind));
    for (const name of Object.keys(record(timings[kind])))
      assert.ok(files.has(name), `${name} is not a ${kind} test file`);
  }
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
  assert.deepEqual(junitSeconds(report, 'unit'), {
    'tools/a.test.mjs': 5 + fileOverhead.unit,
  });
});

await test('integration scheduling keeps import parts away from PostgreSQL disruptors', () => {
  const disruptors = [
    'concurrent-migrations.test.ts',
    'database-restart.test.ts',
    'pool.test.ts',
  ];
  const files = [
    ...disruptors,
    'import-parts.test.ts',
    'a.test.ts',
    'b.test.ts',
    'c.test.ts',
    'd.test.ts',
  ];
  for (const count of [2, 3, 4]) {
    const seen = [];
    for (let index = 1; index <= count; index++) {
      const selected = selectedTests(
        files,
        `${index}/${count}`,
        'integration',
        {},
      );
      if (selected.includes('import-parts.test.ts'))
        assert.deepEqual(
          selected.filter((file) => disruptors.includes(file)),
          [],
        );
      seen.push(...selected);
    }
    assert.deepEqual(
      seen.sort((left, right) => left.localeCompare(right)),
      [...files].sort((left, right) => left.localeCompare(right)),
    );
  }
  assert.deepEqual(
    selectedTests(files, '1/1', 'integration', {}).length,
    files.length,
  );
});

await test('integration command propagates failure and keeps coverage configurable', () => {
  const directory = mkdtempSync(join(tmpdir(), 'integration-runner-'));
  try {
    mkdirSync(join(directory, 'tools'));
    mkdirSync(join(directory, 'tests/integration'), { recursive: true });
    for (const name of ['run-tests.mjs', 'workspace.mjs', 'test-timings.json'])
      copyFileSync(
        new URL(name, import.meta.url),
        join(directory, 'tools', name),
      );
    copyFileSync(
      new URL('../node-test.config.json', import.meta.url),
      join(directory, 'node-test.config.json'),
    );
    const file = join(directory, 'tests/integration/fixture.test.mjs');
    writeFileSync(
      file,
      "import test from 'node:test'; test('fixture', () => {});",
    );
    for (const coverage of ['on', 'off']) {
      const result = spawnSync(
        process.execPath,
        ['tools/run-tests.mjs', 'integration'],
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
      ['tools/run-tests.mjs', 'integration'],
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
      ['tools/run-tests.mjs', 'timings', 'integration', '--print', report],
      { cwd: directory, env, encoding: 'utf8' },
    );
    assert.equal(printed.status, 0, printed.stderr);
    assert.deepEqual(JSON.parse(printed.stdout), {});
    writeFileSync(file, "throw new Error('deliberate integration failure');");
    const failure = spawnSync(
      process.execPath,
      ['tools/run-tests.mjs', 'integration'],
      { cwd: directory, env, encoding: 'utf8' },
    );
    assert.equal(failure.status, 1, failure.stdout + failure.stderr);
    assert.match(
      failure.stdout + failure.stderr,
      /deliberate integration failure/,
    );
    for (const args of [
      ['other'],
      ['timings', 'unit'],
      ['integration', '--shard=x'],
      ['integration', '--shard=1/4', '--shard=2/4'],
    ])
      assert.notEqual(
        spawnSync(process.execPath, ['tools/run-tests.mjs', ...args], {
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
