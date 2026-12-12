/**
 * The write deadline of the pool against the migrated schema.
 *
 * `isWriteStatement` in `packages/storage-server/src/pool-observer.ts` gives
 * the longer client deadline to every call of a `notesapp_` function that is
 * not in `readOnlyFunctions`. These tests hold that list equal to the
 * functions that the schema declares `stable` or `immutable`, and check each
 * call site of the stores against the volatility of its function.
 */
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import pg from 'pg';
import {
  isWriteStatement,
  readOnlyFunctions,
} from '@tidynotebook/storage-server';
import { createDisposableDatabase } from './support/database.ts';

const database = await createDisposableDatabase();
const volatility = new Map<string, string>();
{
  const client = new pg.Client({ connectionString: database.migrationUrl });
  await client.connect();
  try {
    const { rows } = await client.query<{ name: string; volatile: string }>(
      `select p.proname as name, p.provolatile as volatile
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname like 'notesapp\\_%'`,
    );
    for (const row of rows) {
      const known = volatility.get(row.name);
      // An overload that can write makes the name a write.
      if (known === undefined || row.volatile === 'v')
        volatility.set(row.name, row.volatile);
    }
  } finally {
    await client.end();
  }
}

await test('the read-only list names each stable or immutable function of the schema', () => {
  const readOnly = [...volatility]
    .filter(([, volatile]) => volatile !== 'v')
    .map(([name]) => name)
    .sort();
  assert.deepEqual([...readOnlyFunctions].sort(), readOnly);
});

async function sourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, {
    recursive: true,
    withFileTypes: true,
  });
  return entries
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.endsWith('.ts') &&
        !entry.name.endsWith('.test.ts'),
    )
    .map((entry) => join(entry.parentPath, entry.name));
}

await test('each function call of the stores gets the deadline of its volatility', async () => {
  const root = join(import.meta.dirname, '../..');
  const files = [
    ...(await sourceFiles(join(root, 'packages/storage-server/src'))),
    ...(await sourceFiles(join(root, 'apps/server/src'))),
  ];
  const calls = new Map<string, string>();
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    for (const [call, name] of text.matchAll(
      /select\s+(?:[\w"*,\s]+\s+from\s+)?(?:public\.)?(notesapp_\w+)\s*\(/gi,
    ))
      if (name !== undefined) calls.set(name.toLowerCase(), call);
  }
  assert.ok(calls.size > 50, 'the scan found too few call sites');
  for (const [name, call] of calls) {
    const volatile = volatility.get(name);
    assert.ok(volatile !== undefined, `${name} is not in the schema`);
    assert.equal(
      isWriteStatement(`${call}$1)`),
      volatile === 'v',
      `${name} has volatility ${volatile}`,
    );
  }
});

await database.destroy();
