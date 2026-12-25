/** The marks of the feed cursors. */
import { createHash } from 'node:crypto';
import type pg from 'pg';

/**
 * Reads the digest that marks each cursor, or `null` when its record is gone.
 *
 * It comes from the commit time, in the microseconds that the
 * database keeps. A dump holds that time in full. One transaction writes every
 * record of a cursor, so each of them has the same time.
 */
export async function readCursorMarks(
  client: pg.PoolClient,
  workspaceId: string,
  cursors: readonly string[],
): Promise<readonly (string | null)[]> {
  const { rows } = await client.query(
    `select (select (extract(epoch from c.committed_at) * 1000000)::bigint::text
               from sync_changes c
               where c.workspace_id = $1 and c.cursor = asked.cursor
               limit 1) as time
       from unnest($2::bigint[]) with ordinality as asked(cursor, place)
       order by asked.place`,
    [workspaceId, cursors],
  );
  return cursors.map((cursor, index) => {
    const time = rows[index]?.time ?? null;
    if (time === null) return null;
    return createHash('sha256')
      .update([workspaceId, cursor, time].join(':'), 'utf8')
      .digest('base64url')
      .slice(0, 22);
  });
}
