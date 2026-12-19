/**
 * Migrates the database of one worktree and makes its first account.
 *
 * It is a process of its own, so the memory of the migrations ends with it.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { bootstrapOwner, loadServerConfig } from '@tidynotebook/server';
import {
  createDocumentService,
  developmentPasswords,
  migrationsFolder,
  openIdentityStore,
  runMigrations,
} from '@tidynotebook/storage-server';
import pg from 'pg';
import { account } from './settings.ts';

const databaseUrl = process.argv[2] ?? '';

await runMigrations({
  databaseUrl,
  runtimePassword: developmentPasswords.runtime,
  authPassword: developmentPasswords.identity,
  documents: createDocumentService(),
});

const config = loadServerConfig(process.env);
const identity = openIdentityStore(config.databaseUrl, { poolSize: 1 });
const hasAccount = await identity.hasAccount();
await identity.close();
if (!hasAccount) await bootstrapOwner({ config, name: 'Owner', ...account });

// Drizzle compares the time of a migration and not its text, so it stays
// silent when the database has a migration of another branch or an old form of
// one that changed.
const client = new pg.Client({ connectionString: databaseUrl });
await client.connect();
const applied = await client.query<{ hash: string }>(
  'select hash from drizzle.__drizzle_migrations',
);
await client.end();
const local = new Set(
  readdirSync(migrationsFolder())
    .filter((name) => name.endsWith('.sql'))
    .map((name) =>
      createHash('sha256')
        .update(readFileSync(join(migrationsFolder(), name)))
        .digest('hex'),
    ),
);
if (
  applied.rows.length !== local.size ||
  applied.rows.some((row) => !local.has(row.hash))
)
  process.stderr.write(
    'The migrations of this database are not the migrations of this branch. If the application fails, run "pnpm dev reset".\n',
  );
