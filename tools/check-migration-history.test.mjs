import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { migrationHistoryFailures } from './check-migration-history.mjs';

await test('migrations on main can only be extended', (t) => {
  const directory = mkdtempSync(
    join(tmpdir(), 'tidynotebook-migration-history-'),
  );
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  /** @param {string[]} args */
  const git = (args) =>
    execFileSync('git', args, { cwd: directory, stdio: 'pipe' });
  const migrations = join(directory, 'packages/storage-server/migrations');
  const original = join(migrations, '0000_initial.sql');
  const journal = join(migrations, 'meta/_journal.json');
  const initial = { idx: 0, tag: '0000_initial', when: 1 };
  const next = { idx: 1, tag: '0001_add_note', when: 2 };
  mkdirSync(join(migrations, 'meta'), { recursive: true });
  writeFileSync(original, 'select 1;\n');
  writeFileSync(journal, JSON.stringify({ entries: [initial] }));
  git(['init', '-q']);
  git(['add', 'packages']);
  git([
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'test: seed migration history',
  ]);

  writeFileSync(join(migrations, '0001_add_note.sql'), 'select 2;\n');
  writeFileSync(journal, JSON.stringify({ entries: [initial, next] }, null, 2));
  git(['add', 'packages']);
  assert.deepEqual(migrationHistoryFailures(directory, 'HEAD'), []);

  writeFileSync(original, 'select 3;\n');
  assert.match(
    migrationHistoryFailures(directory, 'HEAD').join('\n'),
    /0000_initial\.sql/,
  );

  rmSync(original);
  assert.match(
    migrationHistoryFailures(directory, 'HEAD').join('\n'),
    /0000_initial\.sql/,
  );

  writeFileSync(original, 'select 1;\n');
  for (const entries of [
    [],
    [next, initial],
    [{ ...initial, when: 5 }, next],
  ]) {
    writeFileSync(journal, JSON.stringify({ entries }));
    assert.match(
      migrationHistoryFailures(directory, 'HEAD').join('\n'),
      /changed an existing entry/,
    );
  }
});
