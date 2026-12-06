import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import {
  clientQueryDeadline,
  databaseWorkloads,
} from './database-workloads.ts';

await test('every database workload orders its lock, statement and client limits', () => {
  for (const [name, limits] of Object.entries(databaseWorkloads)) {
    assert.ok(
      Number.isInteger(limits.lockTimeoutMs) && limits.lockTimeoutMs >= 0,
      name,
    );
    assert.ok(Number.isInteger(limits.statementTimeoutMs), name);
    assert.ok(limits.lockTimeoutMs < limits.statementTimeoutMs, name);
    assert.ok(limits.statementTimeoutMs < clientQueryDeadline(0, limits), name);
  }
});

await test('application queries change database timeouts through the workload module', async () => {
  const roots = [
    import.meta.dirname,
    join(import.meta.dirname, '../../../apps/server/src'),
  ];
  const writes =
    /\b(?:set\s+(?:(?:local|session)\s+)?|reset\s+|set_config\s*\(\s*['"])(?:lock_timeout|statement_timeout)\b/i;
  const direct = [];
  for (const root of roots) {
    for (const path of await readdir(root, { recursive: true })) {
      if (
        !path.endsWith('.ts') ||
        path.endsWith('.test.ts') ||
        path === 'database-workloads.ts'
      )
        continue;
      const source = await readFile(join(root, path), 'utf8');
      if (
        writes.test(source) ||
        (/\bwriteDatabaseTimeouts\s*\(/.test(source) &&
          path !== 'pool.ts' &&
          path !== 'migrate.ts')
      )
        direct.push(path);
    }
  }
  assert.deepEqual(direct, []);
});
