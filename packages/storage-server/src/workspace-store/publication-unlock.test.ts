import assert from 'node:assert/strict';
import test from 'node:test';
import pg from 'pg';
import { unlockPublication } from './publication-unlock.ts';

const now = new Date('2026-09-16T12:00:00.000Z');
const passwordDigest = 'the stored hash';

/** A pool that answers one stored note link and records each statement. */
function poolWith(digest: string | null) {
  const statements: string[] = [];
  const rowsOf = (statement: string): readonly object[] => {
    if (statement.includes('notesapp_publication_by_token'))
      return [
        {
          publication_id: '00000000-0000-4000-8000-000000000001',
          workspace_id: '00000000-0000-4000-8000-000000000002',
          owner_account_id: '00000000-0000-4000-8000-000000000003',
          scope_kind: 'note',
          scope_file_id: '00000000-0000-4000-8000-000000000004',
          scope_path: null,
          created_at: new Date('2026-09-01T12:00:00.000Z'),
          expires_at: null,
          revoked_at: null,
          password_protected: digest !== null,
        },
      ];
    return statement.startsWith('select password_digest')
      ? [{ password_digest: digest }]
      : [];
  };
  const client: pg.PoolClient = Object.assign(new pg.Client(), {
    query: (statement: string) => {
      statements.push(statement);
      return Promise.resolve({ rows: rowsOf(statement) });
    },
    release: () => {},
  });
  const pool = Object.assign(new pg.Pool(), {
    connect: () => Promise.resolve(client),
  });
  const wroteTicket = () =>
    statements.some((statement) => statement.includes('reading_tickets'));
  return { pool, wroteTicket };
}

function attempt(verify: (digest: string) => Promise<boolean>) {
  return {
    tokenDigest: 'a'.repeat(64),
    ticketDigest: 'b'.repeat(64),
    now,
    verify,
  };
}

await test('a link without a password gives no ticket for any password', async () => {
  const { pool, wroteTicket } = poolWith(null);
  let checks = 0;
  const result = await unlockPublication(
    pool,
    attempt(() => {
      checks += 1;
      return Promise.resolve(true);
    }),
  );
  assert.deepEqual(result, { ok: false, cause: 'no_password' });
  assert.equal(checks, 0);
  assert.equal(wroteTicket(), false);
});

await test('a link with a password gives a ticket for that password only', async () => {
  const verify = (digest: string) => Promise.resolve(digest === passwordDigest);
  const right = poolWith(passwordDigest);
  assert.equal((await unlockPublication(right.pool, attempt(verify))).ok, true);
  assert.equal(right.wroteTicket(), true);

  const wrong = poolWith('another hash');
  assert.deepEqual(await unlockPublication(wrong.pool, attempt(verify)), {
    ok: false,
    cause: 'locked',
  });
  assert.equal(wrong.wroteTicket(), false);
});
