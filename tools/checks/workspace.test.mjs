import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { trackedFiles, workspaces } from '../workspace.mjs';

// The fixture is a disposable git tree under the system temporary directory.
await test('the list holds tracked and new files, and no link or ignored file', () => {
  const directory = mkdtempSync(join(tmpdir(), 'tidynotebook-workspace-'));
  try {
    spawnSync('git', ['init', '-q'], { cwd: directory });
    writeFileSync(join(directory, '.gitignore'), 'ignored/\n');
    writeFileSync(join(directory, 'tracked.md'), '# Tracked\n');
    spawnSync('git', ['add', 'tracked.md'], { cwd: directory });
    writeFileSync(join(directory, 'new.json'), '{}\n');
    mkdirSync(join(directory, 'ignored'));
    writeFileSync(join(directory, 'ignored', 'data.json'), '{}\n');
    symlinkSync('tracked.md', join(directory, 'link.md'));
    assert.deepEqual(trackedFiles(directory).sort(), [
      '.gitignore',
      'new.json',
      'tracked.md',
    ]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

await test('a directory that is not a git tree fails with a clear message', () => {
  const directory = mkdtempSync(
    join(tmpdir(), 'tidynotebook-workspace-plain-'),
  );
  try {
    assert.throws(() => trackedFiles(directory), /git could not list/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

await test('the workspaces hold the root package infra when it has a manifest', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'tidynotebook-workspace-root-'));
  try {
    mkdirSync(join(directory, 'packages', 'catalog'), { recursive: true });
    writeFileSync(
      join(directory, 'packages', 'catalog', 'package.json'),
      '{"name":"@tidynotebook/catalog"}\n',
    );
    assert.deepEqual(
      (await workspaces(directory)).map((item) => item.manifest.name),
      ['@tidynotebook/catalog'],
    );
    mkdirSync(join(directory, 'infra'));
    writeFileSync(
      join(directory, 'infra', 'package.json'),
      '{"name":"@tidynotebook/infra"}\n',
    );
    assert.deepEqual(
      (await workspaces(directory)).map((item) => item.manifest.name),
      ['@tidynotebook/catalog', '@tidynotebook/infra'],
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
