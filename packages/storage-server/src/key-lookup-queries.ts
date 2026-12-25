/**
 * Statements that read rows of one workspace and look up a revision, content,
 * file, or note document for each row.
 *
 * Each lookup is a LATERAL subquery with LIMIT 1 on the full key, for the
 * reason that archive-queries.ts states: with plain joins, a workspace that
 * the statistics do not know made the planner use an index on the workspace
 * alone and compare the key in a join filter, which read every row of the
 * workspace for each outer row. A key compared to an outer column keeps the
 * whole key in the index condition. Each key is unique, so LIMIT 1 does not
 * change the rows.
 *
 * The note query of a published link uses the same form and lives in
 * workspace-store/publications-repository.ts, beside the rule that it holds.
 */

/** The head text of each live note of these file IDs. */
export const portableLinkSources = `SELECT f.id AS "fileId", f.path, f.head_revision_id AS "headRevisionId",
       c.markdown AS text
  FROM files f
  CROSS JOIN LATERAL (
    SELECT r.content_digest FROM revisions r
    WHERE r.workspace_id = f.workspace_id AND r.id = f.head_revision_id
    LIMIT 1
  ) r
  CROSS JOIN LATERAL (
    SELECT c.markdown FROM contents c
    WHERE c.workspace_id = f.workspace_id AND c.digest = r.content_digest
    LIMIT 1
  ) c
  WHERE f.workspace_id = $1 AND NOT f.deleted AND f.kind = 'note'
    AND f.id = ANY($2::uuid[])`;

/**
 * The path of each revision $2, or for a deletion the last live path before it.
 * More than 10 deletions in a row give no path.
 *
 * The workspace is a column of the outer side, for the reason that
 * archiveNotes in archive-queries.ts states. MATERIALIZED keeps it a column,
 * because the planner can put the constant of a subquery into the lookup.
 */
export const livePathsOfRevisions = `WITH RECURSIVE wanted AS MATERIALIZED (
    SELECT $1::uuid AS workspace_id, unnest($2::uuid[]) AS id
  ), line AS (
    SELECT wanted.id AS start, r.workspace_id, r.id, r.path, r.deleted, 0 AS step
    FROM wanted
    CROSS JOIN LATERAL (
      SELECT r.workspace_id, r.id, r.path, r.deleted FROM revisions r
      WHERE r.workspace_id = wanted.workspace_id AND r.id = wanted.id
      LIMIT 1
    ) r
    UNION ALL
    SELECT l.start, p.workspace_id, p.id, p.path, p.deleted, l.step + 1
    FROM line l
    CROSS JOIN LATERAL (
      SELECT e.workspace_id, e.parent_id FROM revision_parents e
      WHERE e.workspace_id = l.workspace_id AND e.child_id = l.id
        AND e.ordinal = 0
      LIMIT 1
    ) e
    CROSS JOIN LATERAL (
      SELECT p.workspace_id, p.id, p.path, p.deleted FROM revisions p
      WHERE p.workspace_id = e.workspace_id AND p.id = e.parent_id
      LIMIT 1
    ) p
    WHERE l.deleted AND l.step < 10
  )
  SELECT start AS id, path FROM line WHERE NOT deleted /* not null: id, path */`;

/** The size of each live note of these file IDs. */
export const movedNoteSizes = `SELECT f.id AS "fileId", c.size
  FROM files f
  CROSS JOIN LATERAL (
    SELECT r.content_digest FROM revisions r
    WHERE r.workspace_id = f.workspace_id AND r.id = f.head_revision_id
    LIMIT 1
  ) r
  CROSS JOIN LATERAL (
    SELECT c.size FROM contents c
    WHERE c.workspace_id = f.workspace_id AND c.digest = r.content_digest
    LIMIT 1
  ) c
  WHERE f.workspace_id = $1 AND NOT f.deleted AND f.kind = 'note'
    AND f.id = ANY($2::uuid[])`;

const revisionWithContent = `r.id, r.file_id AS "fileId", r.path, r.deleted,
       r.content_digest AS digest, r.message, r.restored_from AS "restoredFrom",
       r.client_time AS "clientTime", r.server_time AS "serverTime",
       r.document_epoch AS epoch, r.merged, c.kind, c.size, c.markdown,
       c.object_id AS "objectId", d.bytes AS document
  FROM (SELECT $1::uuid AS workspace_id, $2::uuid AS id OFFSET 0) q
  CROSS JOIN LATERAL (
    SELECT r.workspace_id, r.id, r.file_id, r.path, r.deleted, r.content_digest,
           r.message, r.restored_from, r.client_time, r.server_time,
           r.document_epoch, r.merged
      FROM revisions r
     WHERE r.workspace_id = q.workspace_id AND r.id = q.id
     LIMIT 1
  ) r
  CROSS JOIN LATERAL (
    SELECT c.kind, c.size, c.markdown, c.object_id FROM contents c
    WHERE c.workspace_id = r.workspace_id AND c.digest = r.content_digest
    LIMIT 1
  ) c`;

/**
 * The revision $2, with its content, and its document when it is the head.
 *
 * OFFSET 0 keeps the key a subquery, for the reason that
 * {@link snapshotRevisionBatch} states.
 */
export const revisionByKey = `SELECT ${revisionWithContent}
  CROSS JOIN LATERAL (
    SELECT f.head_revision_id FROM files f
    WHERE f.workspace_id = r.workspace_id AND f.id = r.file_id
    LIMIT 1
  ) f
  LEFT JOIN LATERAL (
    SELECT d.bytes FROM note_documents d
    WHERE d.workspace_id = r.workspace_id AND d.file_id = r.file_id
      AND f.head_revision_id = r.id
    LIMIT 1
  ) d ON true`;

/** The revision $2, which is the head of its file, with its document. */
export const headRevisionByKey = `SELECT ${revisionWithContent}
  LEFT JOIN LATERAL (
    SELECT d.bytes FROM note_documents d
    WHERE d.workspace_id = r.workspace_id AND d.file_id = r.file_id
    LIMIT 1
  ) d ON true`;

/**
 * One page of the history of one file, newest first, after the revision $3.
 *
 * History lists a version only when the file changes, but it keeps each
 * checkpoint ID for receipts and the document feed.
 */
export const historyVersions = `SELECT r.id, r.file_id AS "fileId", r.path, r.deleted,
       r.content_digest AS "contentDigest", r.actor_account_id AS "actorAccountId",
       r.client_time AS "clientTime", r.server_time AS "serverTime", r.message,
       r.restored_from AS "restoredFrom", r.merged,
       r.link_update AS "linkUpdate", c.size, c.markdown,
       c.object_id AS "objectId"
  FROM revisions r
  CROSS JOIN LATERAL (
    SELECT c.size, c.markdown, c.object_id FROM contents c
    WHERE c.workspace_id = r.workspace_id AND c.digest = r.content_digest
    LIMIT 1
  ) c
  WHERE r.workspace_id = $1 AND r.file_id = $2
    AND ($3::uuid IS NULL OR (r.server_time, r.id) < (
      SELECT r_cur.server_time, r_cur.id FROM revisions r_cur
      WHERE r_cur.workspace_id = $1 AND r_cur.id = $3::uuid
    ))
    AND (
      r.document_epoch IS NULL
      OR r.message IS NOT NULL
      OR r.restored_from IS NOT NULL
      OR NOT EXISTS (
        SELECT 1
        FROM revision_parents AS edge
        CROSS JOIN LATERAL (
          SELECT parent.file_id, parent.content_digest, parent.path, parent.deleted
          FROM revisions AS parent
          WHERE parent.workspace_id = edge.workspace_id
            AND parent.id = edge.parent_id
          LIMIT 1
        ) AS prior
        WHERE edge.workspace_id = r.workspace_id
          AND edge.child_id = r.id
          AND edge.ordinal = 0
          AND prior.file_id = r.file_id
          AND prior.content_digest = r.content_digest
          AND prior.path = r.path
          AND prior.deleted = r.deleted
      )
    )
  ORDER BY r.server_time DESC, r.id DESC
  LIMIT $4`;

/**
 * The revisions $2 of a snapshot, in the given order, up to the body budget
 * $3 (the first revision always fits).
 *
 * OFFSET 0 keeps the wanted list a subquery. Pulled up, its workspace
 * becomes a constant in each lookup again.
 */
export const snapshotRevisionBatch = `with sized as (
     select q.ordinality, r.id as revision_id, r.file_id, r.path,
            r.deleted, r.content_digest as digest, c.kind, c.markdown,
            d.bytes as document, r.document_epoch as epoch, r.server_time,
            sum(case when c.kind = 'markdown' then c.size else 0 end
                + coalesce(octet_length(d.bytes), 0))
              over (order by q.ordinality) as body_bytes
       from (
         select $1::uuid as workspace_id, wanted.id, wanted.ordinality
           from unnest($2::uuid[]) with ordinality wanted(id, ordinality)
         offset 0
       ) q
       left join lateral (
         select r.id, r.workspace_id, r.file_id, r.path, r.deleted,
                r.content_digest, r.document_epoch, r.server_time
           from revisions r
          where r.workspace_id = q.workspace_id and r.id = q.id
          limit 1
       ) r on true
       left join lateral (
         select c.kind, c.markdown, c.size from contents c
          where c.workspace_id = r.workspace_id and c.digest = r.content_digest
          limit 1
       ) c on true
       left join lateral (
         select f.head_revision_id from files f
          where f.workspace_id = r.workspace_id and f.id = r.file_id
          limit 1
       ) f on true
       left join lateral (
         select d.bytes from note_documents d
          where d.workspace_id = r.workspace_id and d.file_id = r.file_id
            and f.head_revision_id = r.id
          limit 1
       ) d on true
   ), batch as (
     select sized.*, count(*) over () as batch_count
       from sized
      where ordinality = 1 or body_bytes <= $3
   )
   select revision_id, file_id, path, deleted, digest, kind, markdown,
          document, epoch, server_time, batch_count
     from batch where kind is not null order by ordinality
   /* not null: revision_id, file_id, path, deleted, digest, kind, server_time, batch_count */`;

/** Which change rows a feed reader may see, by the areas it reads. */
export type SyncFeedVisibility =
  | 'true'
  | 'c.visible_to_version_one'
  | "(not c.visible_to_version_one or c.entity_kind='membership')"
  | 'false';

/** The change rows of one workspace in the cursor range ($2, $3]. */
export function syncFeed(visible: SyncFeedVisibility): string {
  return `select c.cursor,
            c.entity_kind, c.payload,
            c.entity_id,
            c.revision_id,
            c.deleted,
            r.path,
            f.kind as file_kind,
            r.content_digest,
            r.document_update,
            r.document_vector,
            r.document_epoch,
            d.bytes as document_bytes,
            d.epoch as document_current_epoch
      from sync_changes c
      left join lateral (
        select r.path, r.content_digest, r.document_update,
               r.document_vector, r.document_epoch
          from revisions r
         where r.workspace_id = c.workspace_id and r.id = c.revision_id
         limit 1
      ) r on true
      left join lateral (
        select f.kind from files f
         where f.workspace_id = c.workspace_id and f.id = c.entity_id
         limit 1
      ) f on true
      left join lateral (
        select d.bytes, d.epoch from note_documents d
         where d.workspace_id = c.workspace_id and d.file_id = c.entity_id
         limit 1
      ) d on true
      where c.workspace_id = $1 and ${visible}
        and c.cursor > $2::bigint
        and c.cursor <= $3::bigint
      order by c.cursor asc, c.entity_kind asc, c.entity_id asc`;
}

/** One page of the change summaries of one workspace. */
export const changeSummaries = `select c.cursor, c.entity_kind as kind, c.entity_id as id,
       c.committed_at as at, c.revision_id as version, f.kind as file_kind, r.path,
       (c.deleted or c.payload #>> '{task,trashedAt}' is not null) as deleted,
       coalesce(c.payload #>> '{completion,taskId}', c.payload ->> 'taskId') as task_id,
       c.payload #>> '{task,title}' as title,
       (c.payload #>> '{task,revision}')::int as revision,
       c.payload #>> '{task,state}' as state,
       coalesce(c.payload #>> '{completion,id}', c.payload ->> 'completionId') as completion_id,
       coalesce(c.payload #>> '{task,occurrenceId}', c.payload #>> '{completion,occurrenceId}', c.payload ->> 'occurrenceId') as occurrence_id
     from sync_changes c
     left join lateral (
       select r.path from revisions r
        where r.workspace_id=c.workspace_id and r.id=c.revision_id
        limit 1
     ) r on true
     left join lateral (
       select f.kind from files f
        where f.workspace_id=c.workspace_id and f.id=c.entity_id
        limit 1
     ) f on true
     where c.workspace_id=$1
       and ($2::bigint is null or c.cursor > $2 or
         (c.cursor = $2 and (c.entity_kind, c.entity_id) > ($3::sync_entity_kind, $4::uuid)))
       and ($5::timestamptz is null or c.committed_at >= $5)
       and (($6::boolean and c.entity_kind='file') or ($7::boolean and not c.visible_to_version_one))
     order by c.cursor, c.entity_kind, c.entity_id
     limit $8 /* not null: cursor, kind, id, at, deleted */`;
