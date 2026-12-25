/**
 * Checks that no workspace can take the identifier of a lock that all the work
 * of the server shares: a new one of these locks must join the list.
 */
import assert from 'node:assert/strict';
import { glob, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { maintenanceJobs } from '@tidynotebook/logging';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const listFile = 'notesapp_reserved_workspace_id.sql';

/** The first group of each match in the sources of the server. */
async function found(pattern: RegExp): Promise<string[]> {
  const names: string[] = [];
  for await (const file of glob(
    [
      'packages/storage-server/functions/*/*.sql',
      'packages/storage-server/src/**/*.ts',
      'apps/server/src/**/*.ts',
    ],
    { cwd: root },
  )) {
    if (file.endsWith(listFile) || file.endsWith('.test.ts')) continue;
    const text = await readFile(root + file, 'utf8');
    for (const [, name] of text.matchAll(pattern))
      if (name !== undefined) names.push(name);
  }
  return names;
}

await test('the server reserves the identifiers of its shared locks', async () => {
  const list = await readFile(
    `${root}packages/storage-server/functions/workspaces/${listFile}`,
    'utf8',
  );
  const reserved = [...list.matchAll(/hashtext\('([^']+)'\)/g)].map(
    ([, name]) => name,
  );
  const locks = await found(/hashtext\('([^']+)'\)::bigint\)/g);
  const serial = await found(/runSerialized\(\s*'([^']+)'/g);
  const jobs = await found(/runExclusive\(\s*'([^']+)'/g);
  assert.ok(locks.length > 0 && serial.length > 0);
  assert.deepEqual(
    new Set(reserved),
    new Set([
      ...locks,
      ...serial.map((name) => `notesapp:serial:${name}`),
      ...[...maintenanceJobs, ...jobs].map((name) => `notesapp:job:${name}`),
    ]),
  );
});
