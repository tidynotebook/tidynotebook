/**
 * The statements that plan and read a workspace export.
 *
 * A workspace that the statistics do not know yet, for example right after
 * its first large import, has an estimate near one row. With plain joins the
 * planner then used an index on the workspace alone and compared the content
 * digest in a join filter, so it read every content row of the workspace for
 * each file, with the row policies on each row. An export of 1101 notes took
 * 3.6 s instead of 23 ms and could pass the bulk read limit.
 *
 * Each revision and content lookup is a LATERAL subquery with LIMIT 1, which
 * PostgreSQL does not pull up into a join. Its key columns are compared to
 * values of the outer row, not to a constant, so the estimate of the lookup
 * does not use the statistics of one workspace, and the leakproof UUID and
 * text equality lets both key columns into the index condition under the
 * row policies.
 *
 * Path and file ID order are separate statements. The file ID order compares
 * the text of the ID in the database collation, as earlier cursors did. An
 * ICU collation does not keep UUID byte order, so a UUID comparison could
 * skip files after a cursor issued before this change.
 */

const archivePlanSelect = `SELECT f.id, f.path, f.kind, f.head_revision_id, c.size, c.object_id,
    r.content_digest AS digest, f.updated_at
  FROM files f
  CROSS JOIN LATERAL (
    SELECT r.content_digest FROM revisions r
    WHERE r.workspace_id = f.workspace_id AND r.id = f.head_revision_id
      AND NOT r.deleted
    LIMIT 1
  ) r
  CROSS JOIN LATERAL (
    SELECT c.size, c.object_id FROM contents c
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
    AND ($2::text IS NULL OR f.id::text > $2::text)
  ORDER BY f.id::text
  LIMIT $3`;

/**
 * The Markdown of the live note revisions `$2` of workspace `$1`. The wanted
 * revisions are the outer side and carry the workspace as a column. The
 * set-returning unnest keeps that subquery from being pulled up, so the
 * revision lookup compares the workspace to an outer value and not to a
 * constant whose estimate can be one row.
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
  ) c /* not null: markdown */`;
