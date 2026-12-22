import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkedImpact,
  classifyImpact,
  hasPassingCheck,
  firstParentAncestors,
  provenPushBase,
  changedPaths,
} from './ci-scope.mjs';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkResults } from './ci-check.mjs';

await test('only a change under .github selects the workflow lint', () => {
  for (const [path, workflows] of /** @type {const} */ ([
    ['.github/actions/setup/action.yml', true],
    ['Dockerfile', false],
  ]))
    assert.deepEqual(classifyImpact([path]), { workflows });
});

function results() {
  return {
    scope: {
      result: 'success',
      outputs: {
        workflows: 'false',
      },
    },
    static: { result: 'success' },
    build: { result: 'success' },
    unit: { result: 'success' },
    workflows: { result: 'skipped' },
  };
}

await test('Check accepts correct skips and rejects missing, failed or cancelled jobs', () => {
  checkResults(results());
  for (const result of ['failure', 'cancelled', 'skipped', '']) {
    const jobs = results();
    jobs.unit.result = result;
    assert.throws(() => checkResults(jobs), /unit/);
  }
  const unexpected = results();
  unexpected.workflows.result = 'success';
  assert.throws(() => checkResults(unexpected), /workflows/);
  const invalid = results();
  invalid.scope.outputs.workflows = '';
  assert.throws(() => checkResults(invalid), /scope/);
  assert.throws(() => checkResults({}), /scope/);
});

await test('only a successful Check from CI push or manual proof permits a short diff', () => {
  const base = 'a'.repeat(40);
  const checks = {
    check_runs: [
      {
        id: 100,
        name: 'Check',
        head_sha: base,
        status: 'completed',
        conclusion: 'success',
        app: { id: 15368 },
        check_suite: { id: 71 },
      },
    ],
  };
  const workflow = {
    head_sha: base,
    path: '.github/workflows/ci.yml',
    event: 'push',
    check_suite_id: 71,
  };
  for (const conclusion of ['failure', 'cancelled', 'skipped', null]) {
    const passed = hasPassingCheck(
      { check_runs: [{ ...checks.check_runs[0], conclusion }] },
      base,
      { workflow_runs: [workflow] },
    );
    assert.equal(passed, false);
    assert.deepEqual(checkedImpact(['docs/guide/note.md'], passed), {
      workflows: true,
    });
  }
  assert.equal(hasPassingCheck({}, base, {}), false);
  for (const event of ['push', 'workflow_dispatch'])
    assert.equal(
      hasPassingCheck(checks, base, {
        workflow_runs: [{ ...workflow, event }],
      }),
      true,
    );
  for (const changed of [
    { event: 'pull_request' },
    { event: 'schedule' },
    { path: '.github/workflows/other.yml' },
    { head_sha: 'b'.repeat(40) },
    { check_suite_id: 72 },
  ])
    assert.equal(
      hasPassingCheck(checks, base, {
        workflow_runs: [{ ...workflow, ...changed }],
      }),
      false,
    );
  assert.deepEqual(checkedImpact(['docs/guide/note.md'], true), {
    workflows: false,
  });
  assert.deepEqual(checkedImpact(null, true), {
    workflows: true,
  });
});

await test('push proof skips cancelled ancestors and selects the nearest success', async () => {
  const ancestors = ['a', 'b', 'c'].map((value) => value.repeat(40));
  /** @type {string[]} */
  const visited = [];
  const base = await provenPushBase(ancestors, async (sha) => {
    visited.push(sha);
    return sha !== ancestors[0];
  });
  assert.equal(base, ancestors[1]);
  assert.deepEqual(visited, ancestors.slice(0, 2));
});

await test('push proof is bounded and fails closed on missing or failed access', async () => {
  const ancestors = Array.from({ length: 21 }, (_, index) =>
    index.toString(16).padStart(40, '0'),
  );
  /** @type {string[]} */
  const visited = [];
  assert.equal(
    await provenPushBase(ancestors, async (sha) => {
      visited.push(sha);
      return sha === ancestors[20];
    }),
    undefined,
  );
  assert.equal(visited.length, 20);
  assert.equal(await provenPushBase([], async () => true), undefined);
  assert.equal(await provenPushBase(['invalid'], async () => true), undefined);
  assert.equal(
    await provenPushBase(ancestors, async () => {
      throw new Error('API unavailable');
    }),
    undefined,
  );
  assert.deepEqual(checkedImpact(null, false), {
    workflows: true,
  });
});

await test('first-parent history excludes merged side commits and carries source changes', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'scope-history-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  /** @param {string[]} args */
  const git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  git('commit', '--allow-empty', '-m', 'test: base');
  const proven = git('rev-parse', 'HEAD');
  git('checkout', '-b', 'side');
  git('commit', '--allow-empty', '-m', 'test: side');
  const side = git('rev-parse', 'HEAD');
  git('checkout', 'main');
  writeFileSync(join(cwd, 'source.ts'), 'changed');
  git('add', '.');
  git('commit', '-m', 'test: source');
  git('merge', '--no-ff', 'side', '-m', 'test: merge');
  writeFileSync(join(cwd, 'note.md'), 'document');
  git('add', '.');
  git('commit', '-m', 'docs: note');
  const ancestors = firstParentAncestors(cwd);
  assert.equal(ancestors.includes(side), false);
  const base = await provenPushBase(ancestors, async (sha) => sha === proven);
  assert.equal(base, proven);
  const paths = git('diff', '--name-only', base ?? '', 'HEAD').split('\n');
  assert.ok(paths.includes('source.ts'));
  for (let index = 0; index < 22; index++)
    git('commit', '--allow-empty', '-m', 'docs: extra');
  assert.equal(firstParentAncestors(cwd).length, 20);
  assert.equal(firstParentAncestors(cwd).includes(proven), false);
  assert.equal(changedPaths('f'.repeat(40)), null);
});

await test('the fork guard stays in place', () => {
  const workflow = readFileSync(
    new URL('../../.github/workflows/ci.yml', import.meta.url),
    'utf8',
  );
  assert.ok(
    workflow.includes(
      "if: github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name != github.repository",
    ),
  );
});

await test('only the latest trusted Check can prove a SHA after a rerun', () => {
  const sha = 'a'.repeat(40);
  const check = {
    id: 100,
    name: 'Check',
    head_sha: sha,
    app: { id: 15368 },
    check_suite: { id: 71 },
    status: 'completed',
    conclusion: 'success',
  };
  const workflow = {
    head_sha: sha,
    path: '.github/workflows/ci.yml',
    event: 'push',
    check_suite_id: 71,
  };
  for (const conclusion of ['failure', 'cancelled', null]) {
    const newer = { ...check, id: 101, conclusion };
    for (const check_runs of [
      [check, newer],
      [newer, check],
    ])
      assert.equal(
        hasPassingCheck({ check_runs }, sha, { workflow_runs: [workflow] }),
        false,
      );
  }
  assert.equal(
    hasPassingCheck(
      {
        check_runs: [
          { ...check, conclusion: 'failure' },
          { ...check, id: 101 },
        ],
      },
      sha,
      { workflow_runs: [workflow] },
    ),
    true,
  );
  assert.equal(
    hasPassingCheck(
      {
        check_runs: [
          check,
          { ...check, id: 101, conclusion: 'failure', check_suite: { id: 72 } },
        ],
      },
      sha,
      { workflow_runs: [workflow, { ...workflow, check_suite_id: 72 }] },
    ),
    false,
  );
  assert.equal(
    hasPassingCheck({ total_count: 101, check_runs: [check] }, sha, {
      workflow_runs: [workflow],
    }),
    false,
  );
});

await test('the total search budget returns no base even if an API request hangs', async () => {
  let calls = 0;
  /** @type {AbortSignal | undefined} */
  let signal;
  const base = await provenPushBase(
    ['a'.repeat(40), 'b'.repeat(40)],
    (_sha, current) => {
      calls++;
      signal = current;
      return new Promise(() => {});
    },
    { timeoutMs: 10 },
  );
  assert.equal(base, undefined);
  assert.equal(calls, 1);
  assert.equal(signal?.aborted, true);
});

await test('comparison uses the protected tree without treating it as push proof', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'scope-event-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  /** @param {string[]} args */
  const git = (...args) =>
    execFileSync('git', args, { cwd: directory, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  git('commit', '--allow-empty', '-qm', 'test: base');
  const base = git('rev-parse', 'HEAD');
  git('commit', '--allow-empty', '-qm', 'test: main moves on');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('checkout', '-qb', 'topic', base);
  git('commit', '--allow-empty', '-qm', 'test: branch work');
  const event = join(directory, 'event.json');
  const before = 'a'.repeat(40);
  writeFileSync(event, JSON.stringify({ before }));
  const scope = fileURLToPath(new URL('./ci-scope.mjs', import.meta.url));
  for (const [name, ref, comparison] of [
    ['push', 'refs/heads/main', before],
    ['push', 'refs/heads/topic', base],
    ['workflow_dispatch', 'refs/heads/main', base],
    ['schedule', 'refs/heads/main', base],
  ]) {
    const output = join(directory, 'output.txt');
    execFileSync(process.execPath, [scope], {
      cwd: directory,
      env: {
        ...process.env,
        GITHUB_EVENT_NAME: name,
        GITHUB_EVENT_PATH: event,
        GITHUB_OUTPUT: output,
        GITHUB_REF: ref,
        GITHUB_TOKEN: '',
      },
    });
    assert.equal(
      readFileSync(output, 'utf8'),
      `comparison=${comparison}\nworkflows=true\n`,
    );
    rmSync(output);
  }
});
