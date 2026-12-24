/**
 * The schema version has three copies that must agree.
 *
 * `requiredSchemaVersion` in `migrate.ts`, the entry count in
 * `migrations/meta/_journal.json`, and the number that
 * `notesapp_schema_version()` returns all describe the same set. This unit
 * test binds the constant to the journal count, and `access-rules.test.ts`
 * binds it to the function. `pnpm db:functions` changes the two for a new
 * migration.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { openTestDatabase } from '../testing/database.ts';
import { migrationRefusal, requiredSchemaVersion } from './migrate.ts';

/** Reads the number of applied entries from a parsed migration journal. */
function journalEntryCount(value: unknown): number {
  if (
    typeof value === 'object' &&
    value !== null &&
    'entries' in value &&
    Array.isArray(value.entries)
  ) {
    return value.entries.length;
  }
  throw new Error('Tidy Notebook: the migration journal has no entries array.');
}

const entryCount = journalEntryCount(
  JSON.parse(
    await readFile(
      fileURLToPath(
        new URL('../migrations/meta/_journal.json', import.meta.url),
      ),
      'utf8',
    ),
  ),
);

await test('requiredSchemaVersion equals the journal entry count', () => {
  assert.equal(entryCount, requiredSchemaVersion);
});

await test('a migration that refuses the database gives its own sentence', () => {
  const failed = (code: string, message: string) =>
    new Error('Failed query: DO $$ BEGIN END $$', {
      cause: Object.assign(new Error(message), { code }),
    });
  assert.equal(
    migrationRefusal(failed('P0001', 'notesapp: drop the relation a_idx')),
    'Tidy Notebook: drop the relation a_idx',
  );
  assert.equal(migrationRefusal(failed('42P07', 'It exists.')), null);
});

/** What an operator can leave under the name of an index of 0076 or 0078. */
const operatorIndexes = [
  {
    name: 'files_head_revision_idx',
    left: 'another column order',
    make: 'create index files_head_revision_idx on files (head_revision_id, workspace_id) where head_revision_id is not null',
    refused: true,
  },
  {
    name: 'tasks_assignee_idx',
    left: 'no predicate',
    make: 'create index tasks_assignee_idx on tasks (workspace_id, assignee_id)',
    refused: true,
  },
  {
    name: 'tasks_assignee_idx',
    left: 'another table',
    make: 'create index tasks_assignee_idx on memberships (workspace_id, account_id)',
    refused: true,
  },
  {
    name: 'archive_import_uploads_workspace_open',
    left: 'a table',
    make: 'create table archive_import_uploads_workspace_open (id integer)',
    refused: true,
  },
  {
    name: 'files_head_revision_idx',
    left: 'nothing',
    make: 'select',
    refused: false,
  },
  {
    name: 'files_head_revision_idx',
    left: 'the same index with a fill factor',
    make: 'create index files_head_revision_idx on files (workspace_id, head_revision_id) with (fillfactor = 80) where head_revision_id is not null',
    refused: false,
  },
] as const;

await test('the migration of the index definitions', async (t) => {
  await using database = await openTestDatabase();
  const file = await readFile(
    new URL('../migrations/0090_index_definitions.sql', import.meta.url),
    'utf8',
  );
  const check = file.split('--> statement-breakpoint')[0] ?? '';
  for (const { name, left, make, refused } of operatorIndexes)
    await t.test(
      `${refused ? 'refuses' : 'accepts'} ${left} for ${name}`,
      async () => {
        const client = await database.admin.connect();
        try {
          await client.query('begin');
          await client.query(`drop index ${name}`);
          await client.query(make);
          await client.query('set local quote_all_identifiers = on');
          const answer = await client.query(check).then(() => null, String);
          if (refused)
            assert.match(
              answer ?? '',
              new RegExp(
                `notesapp: drop the relation ${name}, which is invalid or has another definition, and build it again: CREATE INDEX CONCURRENTLY ${name} ON `,
              ),
            );
          else {
            assert.equal(answer, null);
            const { rows } = await client.query(
              'select indisvalid from pg_index where indexrelid = to_regclass($1)',
              [name],
            );
            assert.deepEqual(rows, [{ indisvalid: true }]);
          }
        } finally {
          await client.query('rollback');
          client.release();
        }
      },
    );
});
