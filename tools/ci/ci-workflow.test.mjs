import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { record, root } from '../workspace.mjs';
import { checkResults } from './ci-check.mjs';

/** @param {unknown} value
 * @returns {value is {load: (source: string) => unknown}} */
function yamlModule(value) {
  return typeof record(value).load === 'function';
}

/** Read a YAML file of the repository with the installed parser.
 * @param {string} path */
async function loadYaml(path) {
  const web = createRequire(join(root, 'apps/web/package.json'));
  const mermaid = createRequire(web.resolve('mermaid'));
  const parser = createRequire(mermaid.resolve('chevrotain'));
  /** @type {unknown} */
  const yaml = parser('js-yaml');
  assert.ok(yamlModule(yaml));
  return record(yaml.load(await readFile(join(root, path), 'utf8')));
}

await test('CI selects hosted checks and has one fail-closed aggregate', async () => {
  const workflow = await loadYaml('.github/workflows/ci.yml');
  assert.deepEqual(Object.keys(record(workflow.on)), [
    'push',
    'pull_request',
    'workflow_dispatch',
  ]);
  assert.deepEqual(record(workflow.on).push, { branches: ['**'] });
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.deepEqual(workflow.concurrency, {
    group:
      "ci-${{ github.event_name }}-${{ github.ref == 'refs/heads/main' && github.run_id || github.ref }}",
    'cancel-in-progress': true,
  });
  const jobs = record(workflow.jobs);
  assert.deepEqual(record(jobs.scope).permissions, {
    contents: 'read',
    checks: 'read',
    actions: 'read',
  });
  for (const [name, job] of Object.entries(jobs))
    if (name !== 'scope')
      assert.equal(record(record(job).permissions).checks, undefined);
  for (const value of Object.values(jobs)) {
    const job = record(value);
    assert.equal(job['runs-on'], 'ubuntu-latest');
    assert.ok(typeof job['timeout-minutes'] === 'number');
  }
  assert.deepEqual(
    record(record(record(jobs.unit).strategy).matrix).shard,
    [1, 2, 3],
  );
  const scopeSteps = record(jobs.scope).steps;
  assert.ok(Array.isArray(scopeSteps));
  const scopeActions = scopeSteps.map(record);
  const checkout = scopeActions.find((step) =>
    String(step.uses).startsWith('actions/checkout@'),
  );
  assert.equal(record(checkout?.with)['fetch-depth'], 0);
  const protectedHistory = scopeActions.find(
    (step) => step.name === 'Check protected history',
  );
  assert.equal(
    record(protectedHistory?.env).COMPARISON_BASE,
    '${{ steps.scope.outputs.comparison }}',
  );
  assert.equal(record(jobs.workflows).needs, 'scope');
  assert.equal(
    record(jobs.workflows).if,
    "needs.scope.outputs.workflows == 'true'",
  );
  assert.match(
    String(record(jobs.check).name),
    /'Use push checks' \|\| 'Check'/,
  );
  assert.deepEqual(record(jobs.check).needs, [
    'scope',
    'static',
    'build',
    'unit',
    'workflows',
  ]);
  assert.match(String(record(jobs.check).if), /always\(\)/);
  assert.match(
    String(record(jobs.scope).if),
    /head.repo.full_name != github.repository/,
  );
  for (const job of [jobs.static, jobs.build, jobs.unit]) {
    assert.equal(record(job).needs, undefined);
    assert.equal(record(job).if, record(jobs.scope).if);
  }
});

await test('parallel check steps require both tasks to pass', async (context) => {
  const workflow = await loadYaml('.github/workflows/ci.yml');
  const jobs = record(workflow.jobs);
  const directory = await mkdtemp(join(tmpdir(), 'parallel-checks-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(
    join(directory, 'pnpm'),
    [
      '#!/bin/sh',
      'echo "$1"',
      'for check in $FAIL; do',
      '  if [ "$1" = "$check" ]; then',
      '    if [ "$1" = format:check ]; then echo "[warn] file.ts" >&2; fi',
      '    exit 17',
      '  fi',
      'done',
      'touch "$1"',
    ].join('\n'),
    { mode: 0o700 },
  );
  const steps = record(jobs.static).steps;
  assert.ok(Array.isArray(steps));
  const run = steps
    .map(record)
    .find((step) => step.name === 'Check source')?.run;
  assert.equal(typeof run, 'string');
  for (const failure of [
    'format:check',
    'generated:check',
    'generated:check format:check',
    '',
  ]) {
    const result = spawnSync('bash', ['-eo', 'pipefail', '-c', String(run)], {
      cwd: directory,
      encoding: 'utf8',
      env: {
        ...process.env,
        FAIL: failure,
        PATH: `${directory}:${process.env.PATH}`,
      },
      timeout: 5_000,
    });
    assert.equal(result.status, failure ? 17 : 0, result.stderr);
    const failures = failure ? failure.split(' ') : [];
    assert.deepEqual(result.stdout.trim().split('\n'), [
      'contract:lint',
      'generated:check',
      'typecheck',
      'lint',
      'format:check',
      ...(failures.includes('format:check') ? ['[warn] file.ts'] : []),
      ...failures.map((check) => `::error::pnpm ${check} failed`),
    ]);
  }
});

await test('only main saves the dependency cache', async () => {
  const setup = await loadYaml('.github/actions/setup/action.yml');
  const steps = record(setup.runs).steps;
  assert.ok(Array.isArray(steps));
  const actions = steps.map(record);
  const save = actions.find((step) =>
    String(step.uses).startsWith('actions/cache/save@'),
  );
  assert.match(String(save?.if), /github.ref == 'refs\/heads\/main'/);
  assert.ok(
    actions.some((step) =>
      String(step.uses).startsWith('actions/cache/restore@'),
    ),
  );
  assert.ok(
    !actions.some((step) => String(step.uses).startsWith('actions/cache@')),
  );
});

await test('Dependabot opens its pull requests monthly', async () => {
  const config = await loadYaml('.github/dependabot.yml');
  const updates = Array.isArray(config.updates) ? config.updates : [];
  assert.ok(updates.length > 0);
  for (const update of updates)
    assert.equal(record(record(update).schedule).interval, 'monthly');
});

await test('checkResults rejects every failed, cancelled or skipped selected job', () => {
  const jobs = {
    scope: {
      result: 'success',
      outputs: {
        workflows: 'true',
      },
    },
    static: { result: 'success' },
    build: { result: 'success' },
    unit: { result: 'success' },
    workflows: { result: 'success' },
  };
  checkResults(jobs);
  for (const job of Object.values(jobs)) {
    for (const result of ['failure', 'cancelled', 'skipped']) {
      job.result = result;
      assert.throws(() => checkResults(jobs), /passing result/);
    }
    job.result = 'success';
  }
});

await test('release tag builds reach the registry by digest and publish one signed index', async () => {
  const workflow = await loadYaml('.github/workflows/release.yml');
  assert.deepEqual(workflow.on, {
    push: { tags: ['v[0-9]+.[0-9]+.[0-9]+'] },
  });
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.deepEqual(workflow.concurrency, {
    group: 'release-core-${{ github.ref }}',
    'cancel-in-progress': false,
  });
  const jobs = record(workflow.jobs);
  assert.deepEqual(Object.keys(jobs), [
    'compose',
    'build_amd64',
    'build_arm64',
    'publish',
  ]);
  // The pin check reads the tag commit and nothing else, and every build
  // waits for it, so no image of a tag with a stale Compose file is pushed.
  const compose = record(jobs.compose);
  assert.deepEqual(compose.permissions, { contents: 'read' });
  assert.match(String(compose.if), /github\.event\.created/);
  assert.ok(Array.isArray(compose.steps));
  assert.match(
    compose.steps.map((step) => String(record(step).run)).join('\n'),
    /node tools\/release\/release-compose\.mjs check "\$\{TAG#v\}"/,
  );
  assert.ok(
    compose.steps
      .map(record)
      .some(
        ({ run, env }) =>
          run ===
            'node tools/release/app-version.mjs text "$SOURCE_SHA" "$GITHUB_REF"' &&
          record(env).SOURCE_SHA === '${{ steps.checkout.outputs.commit }}',
      ),
    'The tag must be on the commit that changes the version before a build.',
  );
  // The version text needs the first parent of the built commit.
  for (const name of ['compose', 'build_amd64', 'build_arm64']) {
    const { steps } = record(jobs[name]);
    assert.ok(Array.isArray(steps));
    assert.equal(record(record(steps[0]).with)['fetch-depth'], 2, name);
  }
  for (const [name, raw] of Object.entries(jobs)) {
    if (name === 'compose') continue;
    const job = record(raw);
    assert.equal(job.environment, 'release');
    assert.ok(typeof job['timeout-minutes'] === 'number');
    assert.deepEqual(
      job.permissions,
      name === 'publish'
        ? {
            contents: 'read',
            packages: 'write',
            'id-token': 'write',
            attestations: 'write',
          }
        : { contents: 'read', packages: 'write' },
    );
  }
  for (const [arch, runner] of [
    ['amd64', 'ubuntu-24.04'],
    ['arm64', 'ubuntu-24.04-arm'],
  ]) {
    const build = record(jobs[`build_${arch}`]);
    assert.equal(build['runs-on'], runner);
    assert.deepEqual(build.needs, ['compose']);
    assert.match(String(build.if), /github\.event\.created/);
    assert.deepEqual(build.outputs, {
      digest: '${{ steps.image.outputs.digest }}',
    });
    assert.ok(Array.isArray(build.steps));
    const step = record(build.steps[1]);
    assert.equal(step.uses, './.github/actions/build-core');
    assert.equal(record(step.with).arch, arch);
    assert.equal(record(step.with).sha, '${{ steps.checkout.outputs.commit }}');
  }

  const builder = await loadYaml('.github/actions/build-core/action.yml');
  const steps = record(builder.runs).steps;
  assert.ok(Array.isArray(steps));
  const commands = steps.map((step) => String(record(step).run)).join('\n');
  assert.match(commands, /--platform "linux\/\$ARCH"/);
  assert.match(
    commands,
    /if \[\[ "\$NAME" != \*:\* \]\]; then\n\s*output\+=",push-by-digest=true/,
  );
  assert.doesNotMatch(commands, /--load|docker (?:save|load)|node --test/);
  assert.match(
    commands,
    /version="\$\(node tools\/release\/app-version\.mjs text "\$SOURCE_SHA" "\$GITHUB_REF"\)"/,
  );
  assert.match(commands, /--build-arg "APP_VERSION=\$version"/);

  const publish = record(jobs.publish);
  assert.deepEqual(publish.needs, ['build_amd64', 'build_arm64']);
  assert.ok(Array.isArray(publish.steps));
  const index = publish.steps.map(record).find((step) => step.id === 'index');
  assert.equal(index?.run, 'node tools/release/publish-core.mjs');
  assert.deepEqual(index?.env, {
    AMD64_DIGEST: '${{ needs.build_amd64.outputs.digest }}',
    ARM64_DIGEST: '${{ needs.build_arm64.outputs.digest }}',
  });
  const attest = publish.steps
    .map(record)
    .find((step) =>
      String(step.uses).startsWith('actions/attest-build-provenance@'),
    );
  const { image } = await import('../release/core-release.mjs');
  assert.deepEqual(attest?.with, {
    'subject-name': image,
    'subject-digest': '${{ steps.index.outputs.digest }}',
    'push-to-registry': true,
  });

  for (const path of [
    '.github/workflows/release.yml',
    '.github/actions/build-core/action.yml',
  ]) {
    const source = await readFile(join(root, path), 'utf8');
    assert.doesNotMatch(
      source,
      /secrets\.|(?:upload|download)-artifact@|release-workflow\.mjs/,
    );
    for (const match of source.matchAll(/^\s*- uses: (?!\.\/)(.+)$/gm))
      assert.match(match[1] ?? '', /^[\w.-]+\/[\w.-]+@[0-9a-f]{40} # v/);
  }
  const ci = await readFile(join(root, '.github/workflows/ci.yml'), 'utf8');
  assert.match(
    ci,
    /actionlint" \.github\/workflows\/ci.yml \.github\/workflows\/release.yml \.github\/workflows\/main-image.yml/,
  );
});

await test('a main commit gets an attested image outside the release package', async () => {
  const workflow = await loadYaml('.github/workflows/main-image.yml');
  assert.deepEqual(workflow.on, { push: { branches: ['main'] } });
  assert.deepEqual(workflow.concurrency, {
    group: 'main-image-${{ github.sha }}',
    'cancel-in-progress': false,
  });
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  const publish = record(record(workflow.jobs).publish);
  assert.ok(Array.isArray(publish.steps));
  const [checkout, image, attest, , retry] = publish.steps.map(record);
  assert.equal(record(checkout?.with)['fetch-depth'], 2);
  const { image: releases } = await import('../release/core-image.mjs');
  assert.deepEqual(image?.with, {
    arch: 'amd64',
    sha: '${{ github.sha }}',
    name: `${releases}-main:\${{ github.sha }}`,
  });
  assert.deepEqual(attest?.with, {
    'subject-name': `${releases}-main`,
    'subject-digest': '${{ steps.image.outputs.digest }}',
  });
  assert.deepEqual(
    [retry?.uses, retry?.with, retry?.['continue-on-error']],
    [attest?.uses, attest?.with, undefined],
  );
});

await test('a published release gets the Compose file of its tag', async () => {
  const workflow = await loadYaml('.github/workflows/release-compose.yml');
  assert.deepEqual(Object.keys(record(workflow.on)), [
    'release',
    'workflow_dispatch',
  ]);
  assert.deepEqual(record(workflow.on).release, { types: ['published'] });
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  const attach = record(record(workflow.jobs).attach);
  assert.deepEqual(attach.permissions, { contents: 'write' });
  assert.ok(Array.isArray(attach.steps));
  const checkout = record(attach.steps[0]);
  assert.match(String(record(checkout.with).ref), /^refs\/tags\//);
  assert.equal(record(checkout.with)['persist-credentials'], false);
  const upload = record(attach.steps.at(-1));
  assert.equal(
    upload.run,
    'node tools/release/release-compose.mjs upload "$TAG"',
  );
});
