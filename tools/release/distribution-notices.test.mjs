import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
import { dependencyNotices } from './distribution-notices.mjs';
import { root, readJson, record } from '../workspace.mjs';

await test('an installed graph retains notices and refuses a missing required package', async () => {
  await mkdir(join(root, '.tooling'), { recursive: true });
  const directory = await mkdtemp(join(root, '.tooling/notices-test-'));
  try {
    await mkdir(join(directory, 'node_modules/fixture'), { recursive: true });
    await writeFile(
      join(directory, 'package.json'),
      JSON.stringify({
        name: '@tidynotebook/fixture',
        dependencies: { fixture: '1.0.0' },
        optionalDependencies: { absent: '1.0.0' },
      }),
    );
    await writeFile(
      join(directory, 'node_modules/fixture/package.json'),
      JSON.stringify({
        name: 'fixture',
        version: '1.0.0',
        license: 'MIT',
        repository: 'https://example.com/fixture',
      }),
    );
    await writeFile(
      join(directory, 'node_modules/fixture/LICENSE'),
      'Copyright fixture author\nFull license text\n',
    );
    const graph = await dependencyNotices(directory);
    assert.equal(graph.length, 1);
    assert.equal(graph[0]?.name, 'fixture');
    assert.equal(
      graph[0]?.notices[0]?.text,
      'Copyright fixture author\nFull license text\n',
    );
    await rm(join(directory, 'node_modules/fixture/LICENSE'));
    await assert.rejects(dependencyNotices(directory), /No complete notice/);
    await writeFile(
      join(directory, 'node_modules/fixture/package.json'),
      JSON.stringify({
        name: '@npmcli/agent',
        version: '4.0.2',
        license: 'ISC',
        repository: 'https://github.com/npm/agent',
      }),
    );
    const fallbackGraph = await dependencyNotices(directory);
    assert.match(
      fallbackGraph[0]?.notices[0]?.text ?? '',
      /Declared license: ISC/,
    );
    assert.match(
      fallbackGraph[0]?.notices[0]?.text ?? '',
      /no copyright or license notice/,
    );
    await writeFile(
      join(directory, 'node_modules/fixture/package.json'),
      JSON.stringify({
        name: '@npmcli/agent',
        version: '4.0.2',
        license: 'MIT',
        repository: 'https://github.com/npm/agent',
      }),
    );
    await assert.rejects(
      dependencyNotices(directory),
      /reviewed notice does not match/,
    );
    await writeFile(
      join(directory, 'node_modules/fixture/package.json'),
      JSON.stringify({
        name: '@npmcli/agent',
        version: '4.0.3',
        license: 'ISC',
        repository: 'https://github.com/other/agent',
      }),
    );
    await assert.rejects(
      dependencyNotices(directory),
      /reviewed notice does not match/,
    );
    await writeFile(
      join(directory, 'package.json'),
      JSON.stringify({
        name: '@tidynotebook/fixture',
        dependencies: { missingRequiredFixture: '1.0.0' },
      }),
    );
    await assert.rejects(
      dependencyNotices(directory),
      /missingRequiredFixture is missing/,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test('each production dependency of the server has a notice', async () => {
  // The image build makes the same notices, but it runs only after a merge.
  const packages = await dependencyNotices(join(root, 'apps/server'));
  const library = packages.find(({ name }) => name === '@img/sharp-wasm32');
  assert.ok(library?.notices.some(({ text }) => /libvips .*LGPLv3/.test(text)));
});

await test('the Sharp binary inventory matches the installed WebAssembly build', async () => {
  const manifest = await readJson(
    join(root, 'tools/release/sharp-binaries.json'),
  );
  const require = createRequire(
    createRequire(join(root, 'apps/server/package.json')).resolve('sharp'),
  );
  assert.equal(
    record(require('@img/sharp-wasm32/package')).version,
    manifest.sharpVersion,
  );
  assert.equal(
    record(require('sharp').versions).sharp,
    manifest.sharpVersion,
    'The versions of sharp and @img/sharp-wasm32 in pnpm-workspace.yaml differ.',
  );
  assert.deepEqual(require('@img/sharp-wasm32/versions'), manifest.versions);
});

await test('the installed Mermaid registry retains standard layouts and falls back for ELK', async () => {
  const require = createRequire(join(root, 'apps/web/package.json'));
  const module = record(
    require('mermaid/dist/chunks/mermaid.core/chunk-A2MGBORI.mjs'),
  );
  const select = module.getRegisteredLayoutAlgorithm;
  if (typeof select !== 'function')
    throw new Error('The layout registry is missing.');
  for (const name of ['elk', 'elk.layered', 'elk.force', 'elk.mrtree'])
    assert.equal(select(name), 'dagre');
  for (const name of ['dagre', 'swimlane', 'cose-bilkent'])
    assert.equal(select(name), name);
  assert.equal(select('elk', { fallback: 'swimlane' }), 'swimlane');
});
