import assert from 'node:assert/strict';
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { checkRuntimeDependencies } from './runtime-dependencies.mjs';
import { root } from '../workspace.mjs';

/** @param {(directory: string) => Promise<void>} action */
async function fixture(action) {
  await mkdir(join(root, '.tooling'), { recursive: true });
  const directory = await mkdtemp(join(root, '.tooling/runtime-graph-'));
  try {
    await manifest(directory, { name: '@tidynotebook/fixture' });
    await action(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** @param {string} directory @param {Record<string, unknown>} value */
async function manifest(directory, value) {
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'package.json'), JSON.stringify(value));
}

await test('the runtime graph resolves dependencies, aliases and required peers through its virtual store', async () => {
  await fixture(async (directory) => {
    await manifest(directory, {
      name: '@tidynotebook/fixture',
      dependencies: { consumer: '1.0.0', alias: 'npm:provider@1.0.0' },
    });
    const consumer = join(
      directory,
      'node_modules/.pnpm/consumer@1.0.0/node_modules/consumer',
    );
    const provider = join(
      directory,
      'node_modules/.pnpm/provider@1.0.0/node_modules/provider',
    );
    await manifest(consumer, {
      name: 'consumer',
      peerDependencies: { provider: '1.0.0' },
    });
    await manifest(provider, {
      name: 'provider',
      dependencies: { consumer: '1.0.0' },
    });
    await symlink(consumer, join(directory, 'node_modules/consumer'));
    await symlink(provider, join(directory, 'node_modules/alias'));
    await symlink(provider, join(dirname(consumer), 'provider'));
    await symlink(consumer, join(dirname(provider), 'consumer'));
    assert.deepEqual(await checkRuntimeDependencies(directory), {
      packages: 3,
    });
  });
});

await test('only the Sentry bundler package can be absent, and it cannot be installed', async () => {
  await fixture(async (directory) => {
    const sentry = join(directory, 'node_modules/@sentry/node');
    await manifest(sentry, {
      name: '@sentry/node',
      dependencies: { '@sentry/bundler-plugins': '1.0.0' },
    });
    assert.deepEqual(await checkRuntimeDependencies(directory), {
      packages: 2,
    });
    await manifest(join(directory, 'node_modules/@sentry/bundler-plugins'), {
      name: '@sentry/bundler-plugins',
    });
    await assert.rejects(
      checkRuntimeDependencies(directory),
      /excluded runtime tool is installed: @sentry\/bundler-plugins/,
    );
    await rm(join(directory, 'node_modules/@sentry/bundler-plugins'), {
      recursive: true,
    });
    await manifest(sentry, {
      name: '@sentry/node',
      dependencies: { '@sentry/core': '1.0.0' },
    });
    await assert.rejects(
      checkRuntimeDependencies(directory),
      /unresolved required dependency: @sentry\/core/,
    );
  });
});

await test('a first-party runtime package cannot ship its source directory', async () => {
  await fixture(async (directory) => {
    await mkdir(join(directory, 'src'));
    await assert.rejects(
      checkRuntimeDependencies(directory),
      /runtime package ships its source directory: @tidynotebook\/fixture/,
    );
  });
});

await test('a missing required dependency and a missing required peer stop the runtime graph', async () => {
  for (const group of ['dependencies', 'peerDependencies']) {
    await fixture(async (directory) => {
      await manifest(directory, {
        name: '@tidynotebook/fixture',
        [group]: { missing: '1.0.0' },
      });
      await assert.rejects(
        checkRuntimeDependencies(directory),
        /unresolved required/,
      );
    });
  }
});

await test('absent optional dependencies and peers are allowed but present ones need complete dependencies', async () => {
  await fixture(async (directory) => {
    await manifest(directory, {
      name: '@tidynotebook/fixture',
      dependencies: { optional: '1.0.0' },
      optionalDependencies: { optional: '1.0.0' },
      peerDependencies: { peer: '1.0.0' },
      peerDependenciesMeta: { peer: { optional: true } },
    });
    assert.deepEqual(await checkRuntimeDependencies(directory), {
      packages: 1,
    });
    await manifest(join(directory, 'node_modules/optional'), {
      name: 'optional',
      dependencies: { missing: '1.0.0' },
    });
    await assert.rejects(
      checkRuntimeDependencies(directory),
      /optional has an unresolved required dependency: missing/,
    );
    await rm(join(directory, 'node_modules/optional'), { recursive: true });
    await manifest(join(directory, 'node_modules/peer'), {
      name: 'peer',
      peerDependencies: { required: '1.0.0' },
    });
    await assert.rejects(
      checkRuntimeDependencies(directory),
      /peer has an unresolved required peer: required/,
    );
  });
});

await test('the original optional schema-tool graph and a newly required schema tool are refused', async () => {
  for (const group of [
    'optionalDependencies',
    'dependencies',
    'peerDependencies',
  ]) {
    await fixture(async (directory) => {
      await manifest(directory, {
        name: 'better-auth',
        [group]: { 'drizzle-kit': '0.31.10' },
      });
      await manifest(join(directory, 'node_modules/drizzle-kit'), {
        name: 'drizzle-kit',
        version: '0.31.10',
        dependencies: { esbuild: '0.25.12' },
      });
      await assert.rejects(
        checkRuntimeDependencies(directory),
        /excluded runtime tool.*drizzle-kit/,
      );
    });
  }
});

await test('unused schema and compiler entries in the virtual store are refused without a manifest', async () => {
  for (const slot of [
    'drizzle-kit@0.31.10',
    'esbuild@0.25.12',
    '@esbuild+linux-x64@0.25.12',
    '@esbuild-kit+esm-loader@2.6.5',
  ]) {
    await fixture(async (directory) => {
      await mkdir(join(directory, 'node_modules/.pnpm', slot), {
        recursive: true,
      });
      await assert.rejects(
        checkRuntimeDependencies(directory),
        /excluded runtime tool remains/,
      );
    });
  }
});

await test('a renamed directory cannot hide an excluded package and leftover commands are refused', async () => {
  await fixture(async (directory) => {
    await manifest(join(directory, 'node_modules/alias'), {
      name: '@esbuild-kit/core-utils',
    });
    await assert.rejects(
      checkRuntimeDependencies(directory),
      /excluded runtime tool/,
    );
    await rm(join(directory, 'node_modules/alias'), { recursive: true });
    await mkdir(join(directory, 'node_modules/.bin'));
    await writeFile(join(directory, 'node_modules/.bin/esbuild'), 'compiler');
    await assert.rejects(
      checkRuntimeDependencies(directory),
      /excluded runtime tool has a command/,
    );
  });
});

await test('broken optional links and links outside the deployed server are refused', async () => {
  await fixture(async (directory) => {
    await manifest(directory, {
      name: '@tidynotebook/fixture',
      optionalDependencies: { optional: '1.0.0' },
    });
    await mkdir(join(directory, 'node_modules'));
    const link = join(directory, 'node_modules/optional');
    await symlink(join(directory, 'absent'), link);
    await assert.rejects(checkRuntimeDependencies(directory), /ENOENT/);
    await rm(link);
    await symlink(root, link);
    await assert.rejects(
      checkRuntimeDependencies(directory),
      /leaves the deployed server/,
    );
  });
});

await test('package manifests and dependency names must be valid', async () => {
  await fixture(async (directory) => {
    await manifest(directory, { dependencies: {} });
    await assert.rejects(checkRuntimeDependencies(directory), /has no name/);
    for (const name of ['../outside', '..', '@scope/..']) {
      await manifest(directory, {
        name: 'fixture',
        dependencies: { [name]: '1.0.0' },
      });
      await assert.rejects(
        checkRuntimeDependencies(directory),
        /package name is invalid/,
      );
    }
  });
});

await test('a scope or virtual-store link cannot leave the deployed server', async () => {
  for (const name of ['@scope', '.pnpm', '.bin']) {
    await fixture(async (directory) => {
      await mkdir(join(directory, 'node_modules'));
      await symlink(root, join(directory, 'node_modules', name));
      await assert.rejects(
        checkRuntimeDependencies(directory),
        /leaves the deployed server/,
      );
    });
  }
});

await test('the image recipe checks the deployed server before it writes the notices', async () => {
  const dockerfile = await readFile(join(root, 'Dockerfile'), 'utf8');
  const install = dockerfile.search(/^RUN pnpm install --frozen-lockfile/m);
  assert.ok(install > 0);
  const deploy = dockerfile.indexOf(' deploy --prod ');
  const check = dockerfile.indexOf(
    'node tools/release/runtime-dependencies.mjs',
  );
  const notices = dockerfile.indexOf(
    'node tools/release/distribution-notices.mjs',
  );
  assert.ok(install < deploy && deploy < check && check < notices);
});
