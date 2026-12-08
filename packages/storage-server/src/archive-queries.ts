/**
 * The statements that plan and read a workspace export.
 *
 * Each revision and content lookup is a LATERAL subquery with LIMIT 1, which
 * PostgreSQL cannot flatten into a join. So each lookup is a parameterized
 * scan of the full primary key whatever the row estimates are. A workspace
 * that the statistics do not know yet, for example right after its first
 * large import, has an estimate near one row. With a plain join the planner
 * then compared the content digest in a join filter after an index scan on
 * the workspace alone, and read every content row of the workspace for each
 * file, with the row policies on each row. An export of 1101 notes took 3.6 s
 * instead of 23 ms and could pass the bulk read limit.
 *
 * Path and file ID order are separate statements, so that an index gives the
 * order and the keyset bound. The file ID cursor is a UUID, and UUID order is
 * the text order of its lowercase form, which earlier cursors used.
 *
 * The integration tests check the plans of these exact texts.
 */

const archivePlanSelect = `SELECT f.id, f.path, f.kind, f.head_revision_id, c.size, f.updated_at
  FROM files f
  CROSS JOIN LATERAL (
    SELECT r.content_digest FROM revisions r
    WHERE r.workspace_id = f.workspace_id AND r.id = f.head_revision_id
      AND NOT r.deleted
    LIMIT 1
  ) r
  CROSS JOIN LATERAL (
    SELECT c.size FROM contents c
    WHERE c.workspace_id = f.workspace_id AND c.digest = r.content_digest
    LIMIT 1
  ) c
  WHERE f.workspace_id = $1 AND NOT f.deleted`;

/** Live files after the path `$2` (or from the start when null), at most `$3`. */
export const archivePlanByPath = `${archivePlanSelect}
    AND ($2::text IS NULL OR f.path > $2::text)
  ORDER BY f.path
  LIMIT $3`;

/** Live files after the file ID `$2` (or from the start when null), at most `$3`. */
export const archivePlanById = `${archivePlanSelect}
    AND ($2::uuid IS NULL OR f.id > $2::uuid)
  ORDER BY f.id
  LIMIT $3`;

/**
 * The Markdown of the live note revisions `$2` of workspace `$1`. The wanted
 * revisions are the outer side and carry the workspace as a column. The
 * revision lookup then compares the workspace to an outer value, not to a
 * constant whose estimate can be one row, so only the full primary key makes
 * the lookup cheap.
 */
export const archiveNotes = `SELECT r.id, c.markdown
  FROM (SELECT $1::uuid AS workspace_id, unnest($2::uuid[]) AS id) wanted
  CROSS JOIN LATERAL (
    SELECT r.id, r.workspace_id, r.content_digest FROM revisions r
    WHERE r.workspace_id = wanted.workspace_id AND r.id = wanted.id
      AND NOT r.deleted
    LIMIT 1
  ) r
  CROSS JOIN LATERAL (
    SELECT c.markdown FROM contents c
    WHERE c.workspace_id = r.workspace_id AND c.digest = r.content_digest
      AND c.kind = 'markdown'
    LIMIT 1
  ) c`;
