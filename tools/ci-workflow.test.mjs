import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { record, root } from './workspace.mjs';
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
    'schedule',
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
  for (const [name, value] of Object.entries(jobs)) {
    const job = record(value);
    assert.equal(
      job['runs-on'],
      name === 'image_arm64' ? 'ubuntu-24.04-arm' : 'ubuntu-latest',
    );
    assert.ok(typeof job['timeout-minutes'] === 'number');
  }
  assert.deepEqual(
    record(record(record(jobs.unit).strategy).matrix).shard,
    [1, 2, 3],
  );
  assert.deepEqual(
    record(record(record(jobs.integration).strategy).matrix).shard,
    [1, 2, 3, 4],
  );
  const staticSteps = record(jobs.static).steps;
  assert.ok(Array.isArray(staticSteps));
  const staticActions = staticSteps.map(record);
  const checkout = staticActions.find((step) =>
    String(step.uses).startsWith('actions/checkout@'),
  );
  assert.equal(record(checkout?.with)['fetch-depth'], undefined);
  const fetchComparison = staticActions.find(
    (step) => step.name === 'Fetch comparison commit',
  );
  assert.equal(
    String(fetchComparison?.run),
    'git fetch --depth=1 --no-tags origin "$COMPARISON_BASE"',
  );
  const protectedHistory = staticActions.find(
    (step) => step.name === 'Check protected history',
  );
  assert.equal(
    record(protectedHistory?.env).COMPARISON_BASE,
    '${{ needs.scope.outputs.comparison }}',
  );
  const documents = staticSteps
    .map(record)
    .find((step) => step.name === 'Check documents');
  assert.equal(
    record(documents?.env).DOCS_BASE,
    '${{ needs.scope.outputs.base }}',
  );
  assert.deepEqual(record(jobs.workflows).needs, ['scope', 'static']);
  assert.match(String(record(jobs.workflows).if), /!cancelled\(\)/);
  assert.equal(record(jobs.nightly).needs, 'check');
  assert.equal(
    record(jobs.nightly).if,
    "${{ !cancelled() && needs.check.result == 'success' && (github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main')) }}",
  );
  assert.equal(record(record(jobs.image).permissions).packages, undefined);
  assert.equal(record(record(jobs.image_main).permissions).packages, undefined);
  assert.equal(record(jobs.image_main).needs, 'scope');
  assert.equal(record(jobs.image).needs, 'scope');
  assert.match(
    String(record(jobs.image_main).if),
    /github.ref == 'refs\/heads\/main'/,
  );
  assert.match(
    String(record(jobs.image).if),
    /github.ref != 'refs\/heads\/main'/,
  );
  assert.match(
    String(record(jobs.check).name),
    /'Use push checks' \|\| 'Check'/,
  );
  assert.deepEqual(record(jobs.check).needs, [
    'scope',
    'static',
    'unit',
    'integration',
    'image',
    'image_main',
    'image_arm64',
    'image_sources',
    'workflows',
  ]);
  assert.equal(record(jobs.image_arm64).needs, 'scope');
  assert.equal(
    record(jobs.image_arm64).if,
    "needs.scope.outputs.image == 'true'",
  );
  assert.equal(record(jobs.image_arm64)['runs-on'], 'ubuntu-24.04-arm');
  assert.match(String(record(jobs.check).if), /always\(\)/);
  assert.match(
    String(record(jobs.scope).if),
    /head.repo.full_name != github.repository/,
  );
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

await test('the image composite supplies runtime auth and exports only on main', async () => {
  const source = await readFile(
    join(root, '.github/actions/image/action.yml'),
    'utf8',
  );
  assert.doesNotMatch(source, /secrets\./);
  const action = await loadYaml('.github/actions/image/action.yml');
  const steps = record(action.runs).steps;
  assert.ok(Array.isArray(steps));
  const login = steps
    .map(record)
    .find((step) => String(step.uses).startsWith('docker/login-action@'));
  assert.equal(login, undefined);
  const runtime = steps
    .map(record)
    .find((step) => step.uses === './.github/actions/cache-runtime');
  assert.ok(runtime);
  const prepare = steps
    .map(record)
    .find((step) => step.run === 'node tools/ci-image.mjs');
  assert.equal(
    record(prepare?.env).CACHE_WRITE,
    "${{ github.ref == 'refs/heads/main' && github.event_name != 'pull_request' }}",
  );
  const runtimeAction = await loadYaml(
    '.github/actions/cache-runtime/action.yml',
  );
  assert.equal(record(runtimeAction.runs).using, 'node24');
  assert.equal(record(runtimeAction.runs).main, 'index.mjs');
});

await test('checkResults rejects every failed, cancelled or skipped selected job', () => {
  for (const main of [false, true]) {
    const jobs = {
      scope: {
        result: 'success',
        outputs: {
          source: 'true',
          image: 'true',
          workflows: 'true',
        },
      },
      static: { result: 'success' },
      unit: { result: 'success' },
      integration: { result: 'success' },
      image: { result: main ? 'skipped' : 'success' },
      image_main: { result: main ? 'success' : 'skipped' },
      image_arm64: { result: 'success' },
      image_sources: { result: 'success' },
      workflows: { result: 'success' },
    };
    checkResults(jobs, main);
    for (const job of Object.values(jobs).filter(
      (item) => item.result === 'success',
    )) {
      for (const result of ['failure', 'cancelled', 'skipped']) {
        job.result = result;
        assert.throws(() => checkResults(jobs, main), /passing result/);
      }
      job.result = 'success';
    }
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
    'build_amd64',
    'build_arm64',
    'build_sources',
    'publish',
  ]);
  for (const [name, raw] of Object.entries(jobs)) {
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
    assert.equal(build.needs, undefined);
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
  assert.match(commands, /push-by-digest=true,.*push=true/);
  assert.doesNotMatch(commands, /--load|docker (?:save|load)|node --test/);

  const source = record(jobs.build_sources);
  assert.ok(Array.isArray(source.steps));
  assert.equal(record(record(source.steps[1]).with).target, 'source-image');
  const publish = record(jobs.publish);
  assert.deepEqual(publish.needs, [
    'build_amd64',
    'build_arm64',
    'build_sources',
  ]);
  assert.ok(Array.isArray(publish.steps));
  const index = publish.steps.map(record).find((step) => step.id === 'index');
  assert.equal(index?.run, 'node tools/publish-core.mjs');
  assert.deepEqual(index?.env, {
    AMD64_DIGEST: '${{ needs.build_amd64.outputs.digest }}',
    ARM64_DIGEST: '${{ needs.build_arm64.outputs.digest }}',
    SOURCE_DIGEST: '${{ needs.build_sources.outputs.digest }}',
  });
  const attest = publish.steps
    .map(record)
    .find((step) =>
      String(step.uses).startsWith('actions/attest-build-provenance@'),
    );
  const { image } = await import('./core-release.mjs');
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
    /actionlint" \.github\/workflows\/ci.yml \.github\/workflows\/release.yml/,
  );
});
