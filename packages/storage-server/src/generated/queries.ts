// Written by `pnpm db:types`.
export type Queries = {
  "\n      SELECT r.id AS revision_id, r.deleted, r.content_digest AS digest,\n             r.path,\n             c.size, c.object_id,\n             ao.media_type, ao.state\n      FROM revisions r\n      JOIN contents c ON c.workspace_id = r.workspace_id AND c.digest = r.content_digest\n      JOIN attachment_objects ao ON ao.workspace_id = c.workspace_id AND ao.id = c.object_id\n      WHERE r.workspace_id = $1 AND r.id = $2 /* not null: object_id */\n    ": {
    values: readonly [string | null, string | null];
    row: { revision_id: string; deleted: boolean; digest: string; path: string; size: string; object_id: string; media_type: string; state: "temporary" | "finalized" | "unavailable"; };
  };
  "\n      select f.workspace_id, f.id as file_id, f.head_revision_id\n      from files f\n      where f.kind = 'note'\n        and f.head_revision_id is not null\n        and not exists (\n          select 1 from note_documents d\n          where d.workspace_id = f.workspace_id and d.file_id = f.id\n        )\n      order by f.workspace_id, f.id\n    ": {
    values: readonly [];
    row: { workspace_id: string; file_id: string; head_revision_id: string | null; };
  };
  "SELECT * FROM attachment_objects WHERE workspace_id = $1 AND id = $2 FOR UPDATE": {
    values: readonly [string | null, string | null];
    row: { workspace_id: string; id: string; digest: string; size: string; media_type: string; width: number | null; height: number | null; state: "temporary" | "finalized" | "unavailable"; created_at: Date; finalized_at: Date | null; reclaimed_at: Date | null; };
  };
  "SELECT * FROM public.notesapp_preview_purge($1, $2) /* not null: file_ids, file_ids[], revision_ids, revision_ids[], content_digests, content_digests[], attachment_object_ids, attachment_object_ids[], blocking_kind, blocking_kind[], blocking_target_id, blocking_target_id[], blocking_referrer_id, blocking_referrer_id[], blocking_description, blocking_description[] */": {
    values: readonly [string | null, readonly (string | null)[] | null];
    row: { file_ids: (string)[]; revision_ids: (string)[]; content_digests: (string)[]; attachment_object_ids: (string)[]; blocking_kind: (string)[]; blocking_target_id: (string)[]; blocking_referrer_id: (string)[]; blocking_description: (string)[]; };
  };
  "SELECT * FROM public.notesapp_purge_files($1, $2) /* not null: purged_file_ids, purged_file_ids[], purged_revision_ids, purged_revision_ids[] */": {
    values: readonly [string | null, readonly (string | null)[] | null];
    row: { purged_file_ids: (string)[]; purged_revision_ids: (string)[]; reclaimed_bytes: string | null; unreferenced_object_ids: (string | null)[] | null; };
  };
  "SELECT coalesce(sum(size), 0) as bytes\n           FROM public.contents c\n           WHERE c.workspace_id = $1\n             AND c.digest = ANY($2::text[])\n             AND NOT EXISTS (\n               SELECT 1 FROM public.revisions r\n               WHERE r.workspace_id = $1\n                 AND r.content_digest = c.digest\n                 AND NOT (r.file_id = ANY($3::uuid[]))\n             )": {
    values: readonly [string | null, readonly (string | null)[] | null, readonly (string | null)[] | null];
    row: { bytes: string | null; };
  };
  "SELECT f.id AS \"fileId\", c.size\n  FROM files f\n  CROSS JOIN LATERAL (\n    SELECT r.content_digest FROM revisions r\n    WHERE r.workspace_id = f.workspace_id AND r.id = f.head_revision_id\n    LIMIT 1\n  ) r\n  CROSS JOIN LATERAL (\n    SELECT c.size FROM contents c\n    WHERE c.workspace_id = f.workspace_id AND c.digest = r.content_digest\n    LIMIT 1\n  ) c\n  WHERE f.workspace_id = $1 AND NOT f.deleted AND f.kind = 'note'\n    AND f.id = ANY($2::uuid[])": {
    values: readonly [string | null, readonly (string | null)[] | null];
    row: { fileId: string; size: string; };
  };
  "SELECT f.id AS \"fileId\", f.path, f.deleted, r.id AS \"revisionId\",\n       f.updated_at AS \"updatedAt\", c.markdown AS text\n  FROM files f\n  CROSS JOIN LATERAL (\n    SELECT r.id, r.content_digest FROM revisions r\n    WHERE r.workspace_id = f.workspace_id AND r.id = f.head_revision_id\n    LIMIT 1\n  ) r\n  CROSS JOIN LATERAL (\n    SELECT c.markdown FROM contents c\n    WHERE c.workspace_id = f.workspace_id AND c.digest = r.content_digest\n      AND c.kind = 'markdown'\n    LIMIT 1\n  ) c\n  WHERE f.workspace_id = $1 AND f.kind = 'note' AND NOT f.deleted\n    AND f.head_revision_id IS NOT NULL\n    AND ($2::uuid IS NULL OR f.id = $2::uuid)\n    AND ($3::text IS NULL OR f.path LIKE $3::text)\n    AND ($4::uuid IS NULL OR f.id = $4::uuid)\n  ORDER BY f.path\n  LIMIT $5": {
    values: readonly [string | null, string | null, string | null, string | null, string | number | bigint | null];
    row: { fileId: string; path: string; deleted: boolean; revisionId: string; updatedAt: Date; text: string | null; };
  };
  "SELECT f.id AS \"fileId\", f.path, f.head_revision_id AS \"headRevisionId\",\n       c.markdown AS text\n  FROM files f\n  CROSS JOIN LATERAL (\n    SELECT r.content_digest FROM revisions r\n    WHERE r.workspace_id = f.workspace_id AND r.id = f.head_revision_id\n    LIMIT 1\n  ) r\n  CROSS JOIN LATERAL (\n    SELECT c.markdown FROM contents c\n    WHERE c.workspace_id = f.workspace_id AND c.digest = r.content_digest\n    LIMIT 1\n  ) c\n  WHERE f.workspace_id = $1 AND NOT f.deleted AND f.kind = 'note'\n    AND f.id = ANY($2::uuid[])": {
    values: readonly [string | null, readonly (string | null)[] | null];
    row: { fileId: string; path: string; headRevisionId: string | null; text: string | null; };
  };
  "SELECT f.id, f.path, f.kind, f.head_revision_id, c.size, f.updated_at\n  FROM files f\n  CROSS JOIN LATERAL (\n    SELECT r.content_digest FROM revisions r\n    WHERE r.workspace_id = f.workspace_id AND r.id = f.head_revision_id\n      AND NOT r.deleted\n    LIMIT 1\n  ) r\n  CROSS JOIN LATERAL (\n    SELECT c.size FROM contents c\n    WHERE c.workspace_id = f.workspace_id AND c.digest = r.content_digest\n    LIMIT 1\n  ) c\n  WHERE f.workspace_id = $1 AND NOT f.deleted": {
    values: readonly [string | null];
    row: { id: string; path: string; kind: "note" | "attachment"; head_revision_id: string | null; size: string; updated_at: Date; };
  };
  "SELECT f.path, r.id AS \"revisionId\"\n  FROM files f\n  CROSS JOIN LATERAL (\n    SELECT r.id FROM revisions r\n    WHERE r.workspace_id = f.workspace_id AND r.id = f.head_revision_id\n    LIMIT 1\n  ) r\n  WHERE f.workspace_id = $1 AND f.kind = 'attachment' AND NOT f.deleted\n    AND f.head_revision_id IS NOT NULL\n    AND f.path = ANY($2::text[])\n  LIMIT $3": {
    values: readonly [string | null, readonly (string | null)[] | null, string | number | bigint | null];
    row: { path: string; revisionId: string; };
  };
  "SELECT id, workspace_id, digest, state FROM public.notesapp_reclaim_attachments($1) /* not null: id, workspace_id, digest */": {
    values: readonly [Date | string | null];
    row: { id: string; workspace_id: string; digest: string; state: string | null; };
  };
  "SELECT public.notesapp_has_attachment_content_ref($1, $2) as exists": {
    values: readonly [string | null, string | null];
    row: { exists: boolean | null; };
  };
  "SELECT public.notesapp_is_attachment_digest_used($1, $2) as exists": {
    values: readonly [string | null, string | null];
    row: { exists: boolean | null; };
  };
  "SELECT public.notesapp_mark_attachment_unavailable($1, $2) as ok": {
    values: readonly [string | null, string | null];
    row: { ok: boolean | null; };
  };
  "SELECT r.id, c.markdown\n  FROM (SELECT $1::uuid AS workspace_id, unnest($2::uuid[]) AS id) wanted\n  CROSS JOIN LATERAL (\n    SELECT r.id, r.workspace_id, r.content_digest FROM revisions r\n    WHERE r.workspace_id = wanted.workspace_id AND r.id = wanted.id\n      AND NOT r.deleted\n    LIMIT 1\n  ) r\n  CROSS JOIN LATERAL (\n    SELECT c.markdown FROM contents c\n    WHERE c.workspace_id = r.workspace_id AND c.digest = r.content_digest\n      AND c.kind = 'markdown'\n    LIMIT 1\n  ) c /* not null: markdown */": {
    values: readonly [string | null, readonly (string | null)[] | null];
    row: { id: string; markdown: string; };
  };
  "SELECT r.id, r.file_id AS \"fileId\", r.path, r.deleted,\n       r.content_digest AS \"contentDigest\", r.actor_account_id AS \"actorAccountId\",\n       r.client_time AS \"clientTime\", r.server_time AS \"serverTime\", r.message,\n       r.restored_from AS \"restoredFrom\", r.merged,\n       r.link_update AS \"linkUpdate\", c.size, c.markdown,\n       c.object_id AS \"objectId\"\n  FROM revisions r\n  CROSS JOIN LATERAL (\n    SELECT c.size, c.markdown, c.object_id FROM contents c\n    WHERE c.workspace_id = r.workspace_id AND c.digest = r.content_digest\n    LIMIT 1\n  ) c\n  WHERE r.workspace_id = $1 AND r.file_id = $2\n    AND ($3::uuid IS NULL OR (r.server_time, r.id) < (\n      SELECT r_cur.server_time, r_cur.id FROM revisions r_cur\n      WHERE r_cur.workspace_id = $1 AND r_cur.id = $3::uuid\n    ))\n    AND (\n      r.document_epoch IS NULL\n      OR r.message IS NOT NULL\n      OR r.restored_from IS NOT NULL\n      OR NOT EXISTS (\n        SELECT 1\n        FROM revision_parents AS edge\n        CROSS JOIN LATERAL (\n          SELECT parent.file_id, parent.content_digest, parent.path, parent.deleted\n          FROM revisions AS parent\n          WHERE parent.workspace_id = edge.workspace_id\n            AND parent.id = edge.parent_id\n          LIMIT 1\n        ) AS prior\n        WHERE edge.workspace_id = r.workspace_id\n          AND edge.child_id = r.id\n          AND edge.ordinal = 0\n          AND prior.file_id = r.file_id\n          AND prior.content_digest = r.content_digest\n          AND prior.path = r.path\n          AND prior.deleted = r.deleted\n      )\n    )\n  ORDER BY r.server_time DESC, r.id DESC\n  LIMIT $4": {
    values: readonly [string | null, string | null, string | null, string | number | bigint | null];
    row: { id: string; fileId: string; path: string; deleted: boolean; contentDigest: string; actorAccountId: string; clientTime: Date; serverTime: Date; message: string | null; restoredFrom: string | null; merged: boolean; linkUpdate: boolean; size: string; markdown: string | null; objectId: string | null; };
  };
  "SELECT r.id, r.file_id AS \"fileId\", r.path, r.deleted,\n       r.content_digest AS digest, r.message, r.restored_from AS \"restoredFrom\",\n       r.client_time AS \"clientTime\", r.server_time AS \"serverTime\",\n       r.document_epoch AS epoch, r.merged, c.kind, c.size, c.markdown,\n       c.object_id AS \"objectId\", d.bytes AS document\n  FROM (SELECT $1::uuid AS workspace_id, $2::uuid AS id OFFSET 0) q\n  CROSS JOIN LATERAL (\n    SELECT r.workspace_id, r.id, r.file_id, r.path, r.deleted, r.content_digest,\n           r.message, r.restored_from, r.client_time, r.server_time,\n           r.document_epoch, r.merged\n      FROM revisions r\n     WHERE r.workspace_id = q.workspace_id AND r.id = q.id\n     LIMIT 1\n  ) r\n  CROSS JOIN LATERAL (\n    SELECT c.kind, c.size, c.markdown, c.object_id FROM contents c\n    WHERE c.workspace_id = r.workspace_id AND c.digest = r.content_digest\n    LIMIT 1\n  ) c\n  CROSS JOIN LATERAL (\n    SELECT f.head_revision_id FROM files f\n    WHERE f.workspace_id = r.workspace_id AND f.id = r.file_id\n    LIMIT 1\n  ) f\n  LEFT JOIN LATERAL (\n    SELECT d.bytes FROM note_documents d\n    WHERE d.workspace_id = r.workspace_id AND d.file_id = r.file_id\n      AND f.head_revision_id = r.id\n    LIMIT 1\n  ) d ON true": {
    values: readonly [string | null, string | null];
    row: { id: string | null; fileId: string | null; path: string | null; deleted: boolean | null; digest: string | null; message: string | null; restoredFrom: string | null; clientTime: Date | null; serverTime: Date | null; epoch: number | null; merged: boolean | null; kind: "markdown" | "attachment" | null; size: string | null; markdown: string | null; objectId: string | null; document: Buffer | null; };
  };
  "SELECT request_digest, outcome FROM mutation_receipts WHERE workspace_id = $1 AND actor_account_id = $2 AND mutation_id = $3": {
    values: readonly [string | null, string | null, string | null];
    row: { request_digest: string; outcome: unknown; };
  };
  "SELECT workspace_id, object_id, digest FROM public.notesapp_take_attachment_reclaim($1) /* not null: workspace_id, object_id */": {
    values: readonly [number | null];
    row: { workspace_id: string; object_id: string; digest: string | null; };
  };
  "UPDATE attachment_objects SET state = 'finalized', finalized_at = clock_timestamp() WHERE workspace_id = $1 AND id = $2 RETURNING finalized_at": {
    values: readonly [string | null, string | null];
    row: { finalized_at: Date | null; };
  };
  "WITH RECURSIVE wanted AS MATERIALIZED (\n    SELECT $1::uuid AS workspace_id, unnest($2::uuid[]) AS id\n  ), line AS (\n    SELECT wanted.id AS start, r.workspace_id, r.id, r.path, r.deleted, 0 AS step\n    FROM wanted\n    CROSS JOIN LATERAL (\n      SELECT r.workspace_id, r.id, r.path, r.deleted FROM revisions r\n      WHERE r.workspace_id = wanted.workspace_id AND r.id = wanted.id\n      LIMIT 1\n    ) r\n    UNION ALL\n    SELECT l.start, p.workspace_id, p.id, p.path, p.deleted, l.step + 1\n    FROM line l\n    CROSS JOIN LATERAL (\n      SELECT e.workspace_id, e.parent_id FROM revision_parents e\n      WHERE e.workspace_id = l.workspace_id AND e.child_id = l.id\n        AND e.ordinal = 0\n      LIMIT 1\n    ) e\n    CROSS JOIN LATERAL (\n      SELECT p.workspace_id, p.id, p.path, p.deleted FROM revisions p\n      WHERE p.workspace_id = e.workspace_id AND p.id = e.parent_id\n      LIMIT 1\n    ) p\n    WHERE l.deleted AND l.step < 10\n  )\n  SELECT start AS id, path FROM line WHERE NOT deleted /* not null: id, path */": {
    values: readonly [string | null, readonly (string | null)[] | null];
    row: { id: string; path: string; };
  };
  "delete from account_themes where id = $1 and account_id = $2": {
    values: readonly [string | null, string | null];
    row: {  };
  };
  "delete from auth_oauth_access_token where client_id = $1": {
    values: readonly [string | null];
    row: {  };
  };
  "delete from auth_oauth_access_token where refresh_id = any($1::text[])": {
    values: readonly [readonly (string | null)[] | null];
    row: {  };
  };
  "delete from auth_oauth_access_token where refresh_id=$1": {
    values: readonly [string | null];
    row: {  };
  };
  "delete from auth_oauth_access_token where token=$1 and client_id=$2": {
    values: readonly [string | null, string | null];
    row: {  };
  };
  "delete from auth_oauth_client where client_id = $1": {
    values: readonly [string | null];
    row: {  };
  };
  "delete from auth_oauth_consent where client_id = $1": {
    values: readonly [string | null];
    row: {  };
  };
  "delete from auth_oauth_consent where client_id = $1 and user_id = $2": {
    values: readonly [string | null, string | null];
    row: {  };
  };
  "delete from auth_oauth_refresh_token where client_id = $1": {
    values: readonly [string | null];
    row: {  };
  };
  "delete from auth_verification where value like '{%' and (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->>'type' = 'authorization_code' and (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->'query'->>'client_id' = $1": {
    values: readonly [string | null];
    row: {  };
  };
  "delete from notification_channels where account_id=$1 and id=$2": {
    values: readonly [string | null, string | null];
    row: {  };
  };
  "delete from read_only_folders\n         where workspace_id = $1 and path = any($2::text[])": {
    values: readonly [string | null, readonly (string | null)[] | null];
    row: {  };
  };
  "delete from snapshots where token_hash = any($1)": {
    values: readonly [readonly (string | null)[] | null];
    row: {  };
  };
  "delete from task_completions where workspace_id = $1 and id = $2": {
    values: readonly [string | null, string | null];
    row: {  };
  };
  "delete from task_reminders where workspace_id = $1 and task_id = $2\n          and id = any($3::uuid[])": {
    values: readonly [string | null, string | null, readonly (string | null)[] | null];
    row: {  };
  };
  "delete from task_reminders where workspace_id=$1 and task_id=$2 and id=any($3::uuid[])": {
    values: readonly [string | null, string | null, readonly (string | null)[] | null];
    row: {  };
  };
  "delete from tasks t using unnest($2::uuid[], $3::uuid[]) as observed(id,token)\n    where t.workspace_id=$1 and t.id=observed.id and t.trashed_at is not null and t.trash_token=observed.token returning t.id": {
    values: readonly [string | null, readonly (string | null)[] | null, readonly (string | null)[] | null];
    row: { id: string; };
  };
  "insert into account_audit_events\n         (id, account_id, action, target_kind, target_id)\n       values ($1, $2, $3, $4, $5)": {
    values: readonly [string | null, string | null, string | null, string | null, string | null];
    row: {  };
  };
  "insert into account_consents\n                   (account_id, terms_version, privacy_version, accepted_at)\n                   values ($1, $2, $3, now())\n                 on conflict (account_id) do nothing\n                 returning account_id": {
    values: readonly [string | null, string | null, string | null];
    row: { account_id: string; };
  };
  "insert into account_consents\n             (account_id, terms_version, privacy_version, accepted_at)\n             values ($1, $2, $3, now())\n           on conflict (account_id)\n             do update set terms_version = excluded.terms_version,\n                           privacy_version = excluded.privacy_version,\n                           accepted_at = now()": {
    values: readonly [string | null, string | null, string | null];
    row: {  };
  };
  "insert into account_preferences (account_id) values ($1)\n             on conflict (account_id) do nothing": {
    values: readonly [string | null];
    row: {  };
  };
  "insert into account_themes (id, account_id, name, palettes)\n             values ($1, $2, $3, $4::jsonb)": {
    values: readonly [string | null, string | null, string | null, unknown];
    row: {  };
  };
  "insert into auth_oauth_resource\n      (id, identifier, name, access_token_ttl, refresh_token_ttl, allowed_scopes,\n        created_at, updated_at)\n     values ($1, $2, $3, $4, $5, $6, now(), now())\n     on conflict (identifier) do update set\n       name = excluded.name,\n       access_token_ttl = excluded.access_token_ttl,\n       refresh_token_ttl = excluded.refresh_token_ttl,\n       allowed_scopes = excluded.allowed_scopes,\n       signing_algorithm = null,\n       signing_key_id = null,\n       custom_claims = null,\n       dpop_bound_access_tokens_required = false,\n       disabled = false,\n       policy_version = 1,\n       metadata = null,\n       updated_at = excluded.updated_at": {
    values: readonly [string | null, string | null, string | null, number | null, number | null, readonly (string | null)[] | null];
    row: {  };
  };
  "insert into note_client_bindings (workspace_id, file_id, epoch, client_id, account_id, can_write)\n          select $1, $2, $3, ids.client_id, $4, true from unnest($5::bigint[]) ids(client_id)\n          on conflict do nothing": {
    values: readonly [string | null, string | null, number | null, string | null, readonly (string | number | bigint | null)[] | null];
    row: {  };
  };
  "insert into note_documents (workspace_id, file_id, epoch, bytes, state)\n         values ($1, $2, 1, $3, $4)\n         on conflict do nothing": {
    values: readonly [string | null, string | null, Uint8Array | null, Uint8Array | null];
    row: {  };
  };
  "insert into note_links\n         (workspace_id, source_file_id, source_revision_id, source_path, target_path)\n       select $1, link.file_id, link.revision_id, link.source_path, link.target_path\n       from unnest($2::uuid[], $3::uuid[], $4::text[], $5::text[])\n         as link(file_id, revision_id, source_path, target_path)": {
    values: readonly [string | null, readonly (string | null)[] | null, readonly (string | null)[] | null, readonly (string | null)[] | null, readonly (string | null)[] | null];
    row: {  };
  };
  "insert into note_tags (workspace_id, file_id, revision_id, keys, names)\n       select $1, note.file_id, note.revision_id, note.keys, note.names\n       from json_to_recordset($2)\n         as note(file_id uuid, revision_id uuid, keys text[], names text[])\n       on conflict (workspace_id, file_id) do update\n       set revision_id = excluded.revision_id,\n           keys = excluded.keys, names = excluded.names": {
    values: readonly [string | null, unknown];
    row: {  };
  };
  "insert into note_terms (workspace_id, file_id, revision_id, length, holds, terms)\n       select $1, note.file_id, note.revision_id, note.length, note.holds, note.terms\n       from json_to_recordset($2)\n         as note(file_id uuid, revision_id uuid, length integer, holds text[], terms tsvector)\n       on conflict (workspace_id, file_id) do update\n       set revision_id = excluded.revision_id, length = excluded.length,\n           holds = excluded.holds, terms = excluded.terms": {
    values: readonly [string | null, unknown];
    row: {  };
  };
  "insert into notification_channels\n        (account_id,id,kind,name,public_config,sealed_config,enabled,show_task_name,disabled_reason)\n        values ($1,$2,$3,$4,$5,$6,$7,$8,$9)": {
    values: readonly [string | null, string | null, string | null, string | null, unknown, string | null, boolean | null, boolean | null, string | null];
    row: {  };
  };
  "insert into public.archive_import_deletes (workspace_id, account_id, object_key, action, generation, due_at)\n       values ($1, $2, $3, $4, $5, clock_timestamp() + interval '1 hour') on conflict do nothing": {
    values: readonly [string | null, string | null, string | null, string | null, string | null];
    row: {  };
  };
  "insert into public.archive_import_results (workspace_id, account_id, import_id, notes, attachments, skipped_files, skipped_kinds) values ($1, $2, $3, $4, $5, $6, $7)": {
    values: readonly [string | null, string | null, string | null, number | null, number | null, number | null, readonly (string | null)[] | null];
    row: {  };
  };
  "insert into public.archive_import_uploads as existing (workspace_id, account_id, import_id, parts, session_id) values ($1, $2, $3, $4, $5)\n         on conflict (workspace_id, account_id, import_id) do update set parts = excluded.parts,\n           previous_parts = case when existing.parts is null then existing.previous_parts\n             else existing.previous_parts || jsonb_build_array(existing.parts) end\n         where not existing.closed and existing.parts is distinct from excluded.parts": {
    values: readonly [string | null, string | null, string | null, unknown, string | null];
    row: {  };
  };
  "insert into public.archive_import_uploads as existing (workspace_id, account_id, import_id, session_id, closed)\n         values ($1, $2, $3, $4, true)\n         on conflict (workspace_id, account_id, import_id) do update set\n           session_id = coalesce(existing.session_id, excluded.session_id)": {
    values: readonly [string | null, string | null, string | null, string | null];
    row: {  };
  };
  "insert into public.reading_tickets\n              (ticket_digest, workspace_id, publication_id, expires_at)\n            values ($1, $2, $3, now())": {
    values: readonly [string | null, string | null, string | null];
    row: {  };
  };
  "insert into public.reading_tickets\n        (ticket_digest, workspace_id, publication_id, issued_at, expires_at)\n      values ($1, $2, $3, $4, $5)": {
    values: readonly [string | null, string | null, string | null, Date | string | null, Date | string | null];
    row: {  };
  };
  "insert into read_only_folders (workspace_id, path, moved_from)\n         select $1, folder.path, folder.moved_from\n         from unnest($2::text[], $3::text[]) as folder(path, moved_from)\n         on conflict do nothing": {
    values: readonly [string | null, readonly (string | null)[] | null, readonly (string | null)[] | null];
    row: {  };
  };
  "insert into revision_contributors (workspace_id, revision_id, account_id)\n      select $1, added.revision_id, added.account_id\n        from unnest($2::uuid[], $3::uuid[]) as added(revision_id, account_id)": {
    values: readonly [string | null, readonly (string | null)[] | null, readonly (string | null)[] | null];
    row: {  };
  };
  "insert into snapshots\n        (token_hash, workspace_id, account_id, cursor, item_count, page_size, expires_at, protocol_version, includes_notes, includes_tasks)\n      values ($1, $2, $3, $4::bigint, $5, $6, $7::timestamptz,$8,$9,$10)": {
    values: readonly [string | null, string | null, string | null, string | number | bigint | null, number | null, number | null, Date | string | null, number | null, boolean | null, boolean | null];
    row: {  };
  };
  "insert into sync_changes\n         (workspace_id, cursor, entity_kind, entity_id, deleted)\n       values ($1, $2::bigint, 'membership', $3, $4)": {
    values: readonly [string | null, string | number | bigint | null, string | null, boolean | null];
    row: {  };
  };
  "insert into sync_changes (workspace_id, cursor, entity_kind, entity_id, revision_id, deleted)\n     select $1, $2::bigint, 'file', head.file_id, head.revision_id, head.deleted\n       from unnest($3::uuid[], $4::uuid[], $5::boolean[]) as head(file_id,revision_id,deleted)": {
    values: readonly [string | null, string | number | bigint | null, readonly (string | null)[] | null, readonly (string | null)[] | null, readonly (boolean | null)[] | null];
    row: {  };
  };
  "select\n          (select jsonb_build_object('notes', notes, 'attachments', attachments,\n            'skipped', jsonb_build_object('files', skipped_files, 'kinds', skipped_kinds))\n           from public.archive_import_results where workspace_id = $1 and account_id = $2 and import_id = $3) as result,\n          (select jsonb_build_object('parts', parts, 'previousParts', previous_parts, 'generation', generation, 'closed', closed, 'sessionId', session_id,\n            'progress', case when total_files is not null then jsonb_build_object('files', committed_files, 'total', total_files,\n              'digest', archive_digest) end)\n           from public.archive_import_uploads where workspace_id = $1 and account_id = $2 and import_id = $3) as upload": {
    values: readonly [string | null, string | null, string | null];
    row: { result: unknown; upload: unknown; };
  };
  "select 'note' as kind, f.id, f.path\n     from files f\n     where f.workspace_id = $1 and f.id = any($2::uuid[])\n       and f.kind = 'note' and not f.deleted\n     union all\n     select 'attachment', r.id, f.path\n     from revisions r\n     join files f on f.workspace_id = r.workspace_id and f.id = r.file_id\n     where r.workspace_id = $1 and r.id = any($3::uuid[])\n       and f.kind = 'attachment' and not f.deleted\n     order by 1, 2 /* not null: kind, id, path */": {
    values: readonly [string | null, readonly (string | null)[] | null, readonly (string | null)[] | null];
    row: { kind: string; id: string; path: string; };
  };
  "select (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->'query'->>'client_id' as client_id,\n      (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->>'userId' as user_id from auth_verification\n      where identifier = $1 and value like '{%' and (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->>'type' = 'authorization_code'\n      union all select client_id, user_id from auth_oauth_access_token where authorization_code_id = $1\n      union all select client_id, user_id from auth_oauth_refresh_token where authorization_code_id = $1 limit 1 /* not null: client_id, user_id */": {
    values: readonly [string | null];
    row: { client_id: string; user_id: string; };
  };
  "select (select (extract(epoch from c.committed_at) * 1000000)::bigint::text\n               from sync_changes c\n               where c.workspace_id = $1 and c.cursor = asked.cursor\n               limit 1) as time\n       from unnest($2::bigint[]) with ordinality as asked(cursor, place)\n       order by asked.place": {
    values: readonly [string | null, readonly (string | number | bigint | null)[] | null];
    row: { time: string | null; };
  };
  "select (select count(*)::int from auth_oauth_client c where not exists (\n          select 1 from auth_oauth_consent g where g.client_id = c.client_id)) as count,\n        exists(select 1 from auth_oauth_client where client_id = $1) as existing": {
    values: readonly [string | null];
    row: { count: number | null; existing: boolean | null; };
  };
  "select * from notesapp_account_connected_apps() /* not null: grant_id, client_id, scopes, scopes[] */": {
    values: readonly [];
    row: { grant_id: string; client_id: string; client_name: string | null; scopes: (string)[]; last_used_at: Date | null; };
  };
  "select * from notesapp_account_keys() /* not null: key_id, name, created_at, expires_at */": {
    values: readonly [];
    row: { key_id: string; name: string; created_at: Date; expires_at: Date; last_used_at: Date | null; };
  };
  "select * from notesapp_account_sessions() /* not null: session_id, created_at, last_active_at, expires_at */": {
    values: readonly [];
    row: { session_id: string; user_agent: string | null; created_at: Date; last_active_at: Date; expires_at: Date; };
  };
  "select * from notesapp_answer_workspace_invite($1, $2) /* not null: workspace_id, name, personal, role */": {
    values: readonly [string | null, boolean | null];
    row: { workspace_id: string; name: string; personal: boolean; role: string; };
  };
  "select * from notesapp_api_key_identity($1) /* not null: account_id, auth_user_id, standing, email, name */": {
    values: readonly [string | null];
    row: { account_id: string; auth_user_id: string; standing: "active" | "locked"; email: string; name: string; };
  };
  "select * from notesapp_app_changes($1, $2, $3, $4, $5) /* not null: micros, at, workspace_id, changeset_id, revision_id, file_id, kind, path, deleted, before_same_app, link_update, head_revision_id, head_path, head_deleted */": {
    values: readonly [string | null, string | number | bigint | null, string | null, string | null, number | null];
    row: { micros: string; at: Date; workspace_id: string; changeset_id: string; revision_id: string; file_id: string; kind: string; path: string; deleted: boolean; before_revision_id: string | null; before_path: string | null; before_deleted: boolean | null; before_same_app: boolean; link_update: boolean; head_revision_id: string; head_path: string; head_deleted: boolean; head_restored_from: string | null; };
  };
  "select * from notesapp_cleanup_sync($1, $2)": {
    values: readonly [Date | string | null, Date | string | null];
    row: { expired_snapshots: string | null; old_changes: string | null; };
  };
  "select * from notesapp_create_api_key($1, $2, $3, $4) /* not null: key_id, name, created_at, expires_at */": {
    values: readonly [string | null, string | null, string | null, number | null];
    row: { key_id: string; name: string; created_at: Date; expires_at: Date; last_used_at: Date | null; };
  };
  "select * from notesapp_create_workspace_invite($1, $2, $3, $4, $5, $6) /* not null: outcome */": {
    values: readonly [string | null, string | null, string | null, string | null, string | null, string | null];
    row: { outcome: string; invitation_id: string | null; };
  };
  "select * from notesapp_installation_settings()": {
    values: readonly [];
    row: { mail_host: string | null; mail_port: number | null; mail_security: string | null; mail_username: string | null; mail_password_sealed: string | null; mail_sender: string | null; terms_kind: string | null; terms_text: string | null; terms_url: string | null; terms_version: string | null; privacy_kind: string | null; privacy_text: string | null; privacy_url: string | null; privacy_version: string | null; };
  };
  "select * from notesapp_list_invitations() /* not null: invitation_id, email, created_at, expires_at, mailed */": {
    values: readonly [];
    row: { invitation_id: string; email: string; created_at: Date; expires_at: Date; mailed: boolean; };
  };
  "select * from notesapp_list_reports() /* not null: report_id, publication_id, reason, link_state, created_at */": {
    values: readonly [];
    row: { report_id: string; publication_id: string; reason: string; note: string | null; sealed_address: string | null; link_state: string; created_at: Date; };
  };
  "select * from notesapp_oauth_token_identity($1,$2) /* not null: account_id, auth_user_id, standing, grant_id, scopes, scopes[] */": {
    values: readonly [string | null, string | null];
    row: { account_id: string; auth_user_id: string; standing: "active" | "locked"; grant_id: string; scopes: (string)[]; };
  };
  "select * from notesapp_revision_apps($1, $2) /* not null: revision_id */": {
    values: readonly [string | null, readonly (string | null)[] | null];
    row: { revision_id: string; app_name: string | null; };
  };
  "select * from notesapp_revision_contributors($1, $2) /* not null: revision_id, former_member */": {
    values: readonly [string | null, readonly (string | null)[] | null];
    row: { revision_id: string; account_id: string | null; display_name: string | null; former_member: boolean; color_slot: number | null; };
  };
  "select * from notesapp_task_clock($1,$2,$3)": {
    values: readonly [string | null, string | null, string | null];
    row: { zone: string | null; automatic_minutes: number | null; };
  };
  "select * from notesapp_workspace_erasure_queue()": {
    values: readonly [];
    row: { next_workspace_id: string | null; queued: number | null; oldest_requested_at: Date | null; };
  };
  "select * from notesapp_workspace_invite_details($1) /* not null: id, workspace_id, workspace_name, email, role, expires_at, collaboration_enabled */": {
    values: readonly [string | null];
    row: { id: string; workspace_id: string; workspace_name: string; email: string; role: string; inviter_name: string | null; expires_at: Date; collaboration_enabled: boolean; seat_owner_name: string | null; };
  };
  "select * from notesapp_workspace_invite_list($1, $2) /* not null: id, workspace_id, workspace_name, email, role, expires_at, collaboration_enabled */": {
    values: readonly [string | null, string | null];
    row: { id: string; workspace_id: string; workspace_name: string; email: string; role: string; inviter_name: string | null; expires_at: Date; collaboration_enabled: boolean; seat_owner_name: string | null; };
  };
  "select * from notesapp_workspace_seat_preview($1, $2, $3) /* not null: members_used, pending_invites, additional_places */": {
    values: readonly [string | null, readonly (string | null)[] | null, boolean | null];
    row: { member_limit: number | null; members_used: number; pending_invites: number; additional_places: number; };
  };
  "select * from public.notesapp_cleanup_publications($1)": {
    values: readonly [Date | string | null];
    row: { expired_links: string | null; expired_tickets: string | null; };
  };
  "select * from public.notesapp_publication_by_token($1)": {
    values: readonly [string | null];
    row: { publication_id: string | null; workspace_id: string | null; owner_account_id: string | null; scope_kind: string | null; scope_file_id: string | null; scope_path: string | null; password_protected: boolean | null; created_at: Date | null; expires_at: Date | null; revoked_at: Date | null; };
  };
  "select 1": {
    values: readonly [];
    row: { "?column?": number | null; };
  };
  "select 1 as one from read_only_folders where workspace_id = $1 limit 1": {
    values: readonly [string | null];
    row: { one: number | null; };
  };
  "select 1 from public.archive_import_uploads\n           where workspace_id = $1 and account_id = $2 and import_id = $3\n             and not closed and committed_files = $4 and archive_digest = $5": {
    values: readonly [string | null, string | null, string | null, number | null, string | null];
    row: { "?column?": number | null; };
  };
  "select 1 from public.workspaces where id = $1 and deleting_at is null": {
    values: readonly [string | null];
    row: { "?column?": number | null; };
  };
  "select account_id from account_preferences where account_id = $1 for update": {
    values: readonly [string | null];
    row: { account_id: string; };
  };
  "select account_id from memberships where workspace_id=$1": {
    values: readonly [string | null];
    row: { account_id: string; };
  };
  "select account_id, email from notesapp_redeem_handoff($1) /* not null: account_id */": {
    values: readonly [string | null];
    row: { account_id: string; email: string | null; };
  };
  "select account_id, email, lower(btrim(email)) as normalized_email, display_name\n         from notesapp_workspace_member_page($1, $2) /* not null: account_id, email, normalized_email */": {
    values: readonly [string | null, string | null];
    row: { account_id: string; email: string; normalized_email: string; display_name: string | null; };
  };
  "select account_id, email, name, installation_role, state,\n                  created_at, last_active_at, used_bytes::text as used_bytes,\n                  limit_bytes::text as limit_bytes, standing, removal_at, trial_ends_at, trial_ended_at, trial_state,\n                  text_limit_bytes::text as text_limit_bytes,\n                  published_transfer_limit_bytes::text\n                    as published_transfer_limit_bytes,\n                  download_limit_bytes::text as download_limit_bytes,\n                  teams, collaboration, notesapp_account_member_limit(account_id) as member_limit,\n                  notesapp_account_plan_limits(account_id) as plan_limits,\n                  controls_revision::text as controls_revision\n             from notesapp_list_accounts()": {
    values: readonly [];
    row: { account_id: string | null; email: string | null; name: string | null; installation_role: string | null; state: string | null; created_at: Date | null; last_active_at: Date | null; used_bytes: string | null; limit_bytes: string | null; standing: string | null; removal_at: Date | null; trial_ends_at: Date | null; trial_ended_at: Date | null; trial_state: string | null; text_limit_bytes: string | null; published_transfer_limit_bytes: string | null; download_limit_bytes: string | null; teams: boolean | null; collaboration: boolean | null; member_limit: number | null; plan_limits: unknown; controls_revision: string | null; };
  };
  "select account_id, email, removal_at, removal_notices\n             from notesapp_removal_candidates($1) /* not null: account_id, removal_at, removal_notices */": {
    values: readonly [Date | string | null];
    row: { account_id: string; email: string | null; removal_at: Date; removal_notices: number; };
  };
  "select account_id, published_transfer_limit_bytes::text\n            as published_transfer_limit_bytes,\n          download_limit_bytes::text as download_limit_bytes\n          from notesapp_usage_subject($1, $2)": {
    values: readonly [string | null, string | null];
    row: { account_id: string | null; published_transfer_limit_bytes: string | null; download_limit_bytes: string | null; };
  };
  "select account_id, standing from notesapp_session_standing($1) /* not null: account_id, standing */": {
    values: readonly [string | null];
    row: { account_id: string; standing: string; };
  };
  "select account_published_transfer_bytes::text\n            as account_published_transfer_bytes,\n          account_download_bytes::text as account_download_bytes,\n          account_object_writes::text as account_object_writes,\n          account_object_reads::text as account_object_reads,\n          installation_published_transfer_bytes::text\n            as installation_published_transfer_bytes,\n          installation_download_bytes::text as installation_download_bytes,\n          installation_object_writes::text as installation_object_writes,\n          installation_object_reads::text as installation_object_reads\n          from notesapp_stored_usage($1::date, $2)": {
    values: readonly [Date | string | null, string | null];
    row: { account_published_transfer_bytes: string | null; account_download_bytes: string | null; account_object_writes: string | null; account_object_reads: string | null; installation_published_transfer_bytes: string | null; installation_download_bytes: string | null; installation_object_writes: string | null; installation_object_reads: string | null; };
  };
  "select active, writer_epoch::text as epoch from public.notesapp_operator_hosted_plan_writer() /* not null: active */": {
    values: readonly [];
    row: { active: boolean; epoch: string | null; };
  };
  "select admitted, ttl_ms from notesapp_admit_attempts($1, $2, $3) /* not null: admitted, ttl_ms */": {
    values: readonly [readonly (string | null)[] | null, readonly (number | null)[] | null, number | null];
    row: { admitted: boolean; ttl_ms: number; };
  };
  "select bytes, enough\n           from public.notesapp_tag_rename_room($1, $2, $3)\n           /* not null: bytes, enough */": {
    values: readonly [string | null, string | null, number | null];
    row: { bytes: string; enough: boolean; };
  };
  "select c.account_id, c.email, c.installation_role, c.state,\n              public.notesapp_operator_hosted_plan_controls_source_revision(c.account_id)::text\n                as hosted_plan_controls_source_revision,\n              c.created_at, c.standing, c.trial_ends_at, c.trial_ended_at, c.trial_state,\n              c.removal_at, c.limit_bytes::text as limit_bytes,\n              c.text_limit_bytes::text as text_limit_bytes,\n              c.published_transfer_limit_bytes::text\n                as published_transfer_limit_bytes,\n              c.download_limit_bytes::text as download_limit_bytes,\n              c.teams, c.collaboration, notesapp_account_member_limit(c.account_id) as member_limit,\n              notesapp_account_plan_limits(c.account_id) as plan_limits,\n              c.controls_revision::text as controls_revision,\n              c.used_bytes::text as used_bytes,\n              c.text_bytes::text as text_bytes,\n              c.published_transfer_bytes::text as published_transfer_bytes,\n              c.download_bytes::text as download_bytes\n         from notesapp_account_controls($1, $2::date) c": {
    values: readonly [string | null, Date | string | null];
    row: { account_id: string | null; email: string | null; installation_role: string | null; state: string | null; hosted_plan_controls_source_revision: string | null; created_at: Date | null; standing: string | null; trial_ends_at: Date | null; trial_ended_at: Date | null; trial_state: string | null; removal_at: Date | null; limit_bytes: string | null; text_limit_bytes: string | null; published_transfer_limit_bytes: string | null; download_limit_bytes: string | null; teams: boolean | null; collaboration: boolean | null; member_limit: number | null; plan_limits: unknown; controls_revision: string | null; used_bytes: string | null; text_bytes: string | null; published_transfer_bytes: string | null; download_bytes: string | null; };
  };
  "select c.cursor, c.entity_kind as kind, c.entity_id as id,\n       c.committed_at as at, c.revision_id as version, f.kind as file_kind, r.path,\n       (c.deleted or c.payload #>> '{task,trashedAt}' is not null) as deleted,\n       coalesce(c.payload #>> '{completion,taskId}', c.payload ->> 'taskId') as task_id,\n       c.payload #>> '{task,title}' as title,\n       (c.payload #>> '{task,revision}')::int as revision,\n       c.payload #>> '{task,state}' as state,\n       coalesce(c.payload #>> '{completion,id}', c.payload ->> 'completionId') as completion_id,\n       coalesce(c.payload #>> '{task,occurrenceId}', c.payload #>> '{completion,occurrenceId}', c.payload ->> 'occurrenceId') as occurrence_id\n     from sync_changes c\n     left join lateral (\n       select r.path from revisions r\n        where r.workspace_id=c.workspace_id and r.id=c.revision_id\n        limit 1\n     ) r on true\n     left join lateral (\n       select f.kind from files f\n        where f.workspace_id=c.workspace_id and f.id=c.entity_id\n        limit 1\n     ) f on true\n     where c.workspace_id=$1\n       and ($2::bigint is null or c.cursor > $2 or\n         (c.cursor = $2 and (c.entity_kind, c.entity_id) > ($3::sync_entity_kind, $4::uuid)))\n       and ($5::timestamptz is null or c.committed_at >= $5)\n       and (($6::boolean and c.entity_kind='file') or ($7::boolean and not c.visible_to_version_one))\n     order by c.cursor, c.entity_kind, c.entity_id\n     limit $8 /* not null: cursor, kind, id, at, deleted */": {
    values: readonly [string | null, string | number | bigint | null, "file" | "membership" | "task" | "task_completion" | "task_reopen" | "task_purge" | null, string | null, Date | string | null, boolean | null, boolean | null, string | number | bigint | null];
    row: { cursor: string; kind: "file" | "membership" | "task" | "task_completion" | "task_reopen" | "task_purge"; id: string; at: Date; version: string | null; file_kind: "note" | "attachment" | null; path: string | null; deleted: boolean; task_id: string | null; title: string | null; revision: number | null; state: string | null; completion_id: string | null; occurrence_id: string | null; };
  };
  "select case when $1::text is not null then set_config('statement_timeout', $1, $3) end,\n            case when $2::text is not null then set_config('lock_timeout', $2, $3) end": {
    values: readonly [string | null, string | null, boolean | null];
    row: { case: string | null; };
  };
  "select client_id from auth_oauth_client c\n      where coalesce(last_used_at, created_at) < $1::timestamptz - interval '30 days'\n        and not exists (select 1 from auth_oauth_refresh_token r\n          where r.client_id = c.client_id and r.revoked is null and r.expires_at > $1::timestamptz)\n      order by client_id": {
    values: readonly [Date | string | null];
    row: { client_id: string; };
  };
  "select client_id from notesapp_account_connected_apps() /* not null: client_id */": {
    values: readonly [];
    row: { client_id: string; };
  };
  "select client_id, account_id, can_write from note_client_bindings\n        where workspace_id = $1 and file_id = $2 and epoch = $3 and client_id = any($4::bigint[])": {
    values: readonly [string | null, string | null, number | null, readonly (string | number | bigint | null)[] | null];
    row: { client_id: string; account_id: string; can_write: boolean; };
  };
  "select coalesce(last_used_at, created_at) < $2::timestamptz - interval '30 days'\n          and not exists (select 1 from auth_oauth_refresh_token r\n            where r.client_id = c.client_id and r.revoked is null and r.expires_at > $2::timestamptz) as stale\n        from auth_oauth_client c where client_id = $1": {
    values: readonly [string | null, Date | string | null];
    row: { stale: boolean | null; };
  };
  "select coalesce(notesapp_invitation_address($1),\n            (select email from notesapp_workspace_invite_details($1))) as email": {
    values: readonly [string | null];
    row: { email: string | null; };
  };
  "select coalesce(payload->'resource', payload->'query'->'resource')\n          in (to_jsonb($2::text), jsonb_build_array($2::text)) as matches\n        from (select case when value is json object then value::jsonb end as payload\n          from auth_verification where identifier = $1) as verification\n        where payload->>'type' = 'authorization_code'": {
    values: readonly [string | null, string | null];
    row: { matches: boolean | null; };
  };
  "select count(*) as total from snapshot_items where token_hash = $1": {
    values: readonly [string | null];
    row: { total: string | null; };
  };
  "select count(*)::int as count, coalesce(bool_or(client_id = $1), false) as existing\n      from auth_oauth_consent where user_id = $2 /* not null: count, existing */": {
    values: readonly [string | null, string | null];
    row: { count: number; existing: boolean; };
  };
  "select count(*)::text as held from memberships where account_id = $1 /* not null: held */": {
    values: readonly [string | null];
    row: { held: string; };
  };
  "select current, ttl_ms from notesapp_count_attempt($1, $2) /* not null: current, ttl_ms */": {
    values: readonly [string | null, number | null];
    row: { current: number; ttl_ms: number; };
  };
  "select current, ttl_ms from notesapp_read_attempt($1, $2) /* not null: current, ttl_ms */": {
    values: readonly [string | null, number | null];
    row: { current: number; ttl_ms: number; };
  };
  "select cursor, item_count, page_size, expires_at from snapshots\n      where token_hash = $1 and workspace_id = $2\n        and (not includes_notes or $3) and (not includes_tasks or $4)": {
    values: readonly [string | null, string | null, boolean | null, boolean | null];
    row: { cursor: string; item_count: number; page_size: number; expires_at: Date; };
  };
  "select cursor::text as cursor, account_id, kind, occurred_at,\n              owner_account_id, member_account_id, workspace_id, owner_workspace_memberships\n             from notesapp_operator_account_events($1::bigint, $2) /* not null: cursor, account_id, kind, occurred_at */": {
    values: readonly [string | number | bigint | null, number | null];
    row: { cursor: string; account_id: string; kind: string; occurred_at: Date; owner_account_id: string | null; member_account_id: string | null; workspace_id: string | null; owner_workspace_memberships: number | null; };
  };
  "select d.bytes as document, f.head_revision_id as head, d.epoch, notesapp_member_role($1) as role,\n          notesapp_workspace_writable($1) as writable,\n          notesapp_current_member_color($1) as color_slot\n         from note_documents d join files f on f.workspace_id = d.workspace_id and f.id = d.file_id\n         where d.workspace_id = $1 and d.file_id = $2 and not f.deleted /* not null: role, writable, color_slot */": {
    values: readonly [string | null, string | null];
    row: { document: Buffer; head: string | null; epoch: number; role: string; writable: boolean; color_slot: number; };
  };
  "select day_sent, month_sent from notesapp_count_mail() /* not null: day_sent, month_sent */": {
    values: readonly [];
    row: { day_sent: number; month_sent: number; };
  };
  "select day_sent, month_sent from notesapp_mail_sent() /* not null: day_sent, month_sent */": {
    values: readonly [];
    row: { day_sent: number; month_sent: number; };
  };
  "select distinct client_id, user_id from auth_oauth_refresh_token\n    where rotation_replay_response is not null and rotation_replay_expires_at <= $1": {
    values: readonly [Date | string | null];
    row: { client_id: string; user_id: string; };
  };
  "select distinct substring(path from '^(.*)/') as folder\n         from live_paths\n         where workspace_id = $1 and strpos(path, '/') > 0": {
    values: readonly [string | null];
    row: { folder: string | null; };
  };
  "select distinct t.user_id, notesapp_oauth_account(t.user_id) as account_id\n      from (select client_id, user_id from auth_oauth_access_token union select client_id, user_id from auth_oauth_refresh_token\n        union select client_id, user_id from auth_oauth_consent) t where client_id = any($1::text[]) order by account_id": {
    values: readonly [readonly (string | null)[] | null];
    row: { user_id: string | null; account_id: string | null; };
  };
  "select distinct time_zone from account_preferences where time_zone is not null and not exists (select from pg_catalog.pg_timezone_names where name=time_zone) /* not null: time_zone */": {
    values: readonly [];
    row: { time_zone: string; };
  };
  "select e.command,\n            coalesce(fact.value->'edited', (select coalesce(jsonb_agg(name), '[]')\n              from jsonb_array_elements_text(e.changed_fields) name\n             where e.command = 'edit' and name in ('due','description'))) as edited,\n            coalesce(fact.value->'completionIds', '[]') as added,\n            coalesce(fact.value->'removedIds', '[]') as removed,\n            (select coalesce(jsonb_agg(c.id), '[]') from task_completions c\n              where c.workspace_id = e.workspace_id and c.task_id = e.task_id\n                and fact.value->'completionIds' ? c.id::text) as kept\n       from task_events e\n       cross join lateral (select jsonb_path_query_first(\n         e.changed_fields, '$[*] ? (@.type() == \"object\")') as value) fact\n      where e.workspace_id = $1 and e.task_id = $2\n        and (e.command in ('complete','reopen','return')\n          or (e.command = 'edit' and e.changed_fields ?| array['due','description']))\n      order by e.revision desc": {
    values: readonly [string | null, string | null];
    row: { command: string; edited: unknown; added: unknown; removed: unknown; kept: unknown; };
  };
  "select entity_id from sync_changes where workspace_id = $1\n        and entity_kind = 'task_purge' and entity_id = any($2::uuid[])": {
    values: readonly [string | null, readonly (string | null)[] | null];
    row: { entity_id: string; };
  };
  "select exists (\n       select 1 from workspace_welcome_notes n\n       join workspaces w on w.id = n.workspace_id and w.personal\n       join memberships m on m.workspace_id = w.id and m.role = 'owner'\n       where n.workspace_id = $1 and n.completed_at is null\n         and m.account_id = $2\n         and (n.attempted_at is null or n.attempted_at <= now() - interval '5 minutes')\n     ) as pending /* not null: pending */": {
    values: readonly [string | null, string | null];
    row: { pending: boolean; };
  };
  "select exists(select 1 from auth_oauth_client\n      where client_id = $1 and (scopes is null or $2::text = any(scopes))) as allowed": {
    values: readonly [string | null, string | null];
    row: { allowed: boolean | null; };
  };
  "select exists(select 1 from auth_oauth_client where client_id=$1) as present": {
    values: readonly [string | null];
    row: { present: boolean | null; };
  };
  "select exists(select 1 from auth_oauth_consent where client_id = $1 and user_id = $2) as existing,\n      (select redirect_uris from auth_oauth_client where client_id = $1) as redirect_uris /* not null: redirect_uris[] */": {
    values: readonly [string | null, string | null];
    row: { existing: boolean | null; redirect_uris: (string)[] | null; };
  };
  "select f.head_revision_id as head, d.epoch, notesapp_member_role($1) as role,\n          notesapp_workspace_writable($1) as writable,\n          notesapp_current_member_color($1) as color_slot\n         from note_documents d join files f on f.workspace_id = d.workspace_id and f.id = d.file_id\n         where d.workspace_id = $1 and d.file_id = $2 and not f.deleted /* not null: role, writable, color_slot */": {
    values: readonly [string | null, string | null];
    row: { head: string | null; epoch: number; role: string; writable: boolean; color_slot: number; };
  };
  "select f.id as file_id, f.path, f.head_revision_id as revision_id\n     from files f\n     left join search_index s\n       on s.workspace_id = f.workspace_id and s.file_id = f.id\n     left join note_terms t\n       on t.workspace_id = f.workspace_id and t.file_id = f.id\n      and t.revision_id = f.head_revision_id\n     left join note_tags g\n       on g.workspace_id = f.workspace_id and g.file_id = f.id\n      and g.revision_id = f.head_revision_id\n     where f.workspace_id = $1 and f.kind = 'note' and not f.deleted\n       and f.head_revision_id is not null\n       and ($2::uuid[] is null or f.id = any($2))\n       and ($3::text[] is null or substring(f.path from '^(?:.*/)?') = any($3))\n       and ($4::timestamptz is null or f.updated_at >= $4)\n       and ($5::timestamptz is null or f.updated_at < $5)\n       and ($6::text[] is null or array_to_string(t.holds, ' ') = any($6))\n       and ($7::text[] is null or g.keys @> $7)\n       and ($8::text[] is null or not g.keys && $8)\n       and not exists (\n         select from unnest($9::text[]) as refused(pattern)\n         where s.body ~ refused.pattern or f.path ~ refused.pattern)\n     order by f.updated_at desc, f.path\n     limit $10 /* not null: file_id, path, revision_id */": {
    values: readonly [string | null, readonly (string | null)[] | null, readonly (string | null)[] | null, Date | string | null, Date | string | null, readonly (string | null)[] | null, readonly (string | null)[] | null, readonly (string | null)[] | null, readonly (string | null)[] | null, string | number | bigint | null];
    row: { file_id: string; path: string; revision_id: string; };
  };
  "select feature, reason, disabled_at as at from notesapp_disabled_features() /* not null: feature, reason, at */": {
    values: readonly [];
    row: { feature: string; reason: string; at: Date; };
  };
  "select file_id as \"fileId\", path, revision_id as \"revisionId\"\n         from public.notesapp_tagged_notes($1, $2, $3, $4, $5)\n         /* not null: fileId, path, revisionId */": {
    values: readonly [string | null, string | null, string | null, string | null, number | null];
    row: { fileId: string; path: string; revisionId: string; };
  };
  "select file_id as \"fileId\", remaining\n         from public.notesapp_tag_rename_candidates($1, $2, $3, $4, $5)\n         /* not null: fileId, remaining */": {
    values: readonly [string | null, string | null, number | null, string | null, number | null];
    row: { fileId: string; remaining: number; };
  };
  "select file_id as \"fileId\", revision_id as \"revisionId\", markdown as text\n         from public.notesapp_unread_notes($1, $2, $3, $4)\n         /* not null: fileId, revisionId, text */": {
    values: readonly [string | null, string | null, number | null, number | null];
    row: { fileId: string; revisionId: string; text: string; };
  };
  "select file_id, path, revision_id, changed_at, length, terms, typed, together, holding from public.notesapp_search_candidates($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23) /* not null: file_id, path, revision_id, changed_at, length, typed, together, holding[] */": {
    values: readonly [string | null, readonly (string | null)[] | null, string | null, readonly (string | null)[] | null, readonly (string | null)[] | null, number | null, string | null, readonly (string | null)[] | null, number | null, number | null, readonly (string | null)[] | null, readonly (string | null)[] | null, readonly (string | null)[] | null, readonly (string | null)[] | null, readonly (string | null)[] | null, string | null, readonly (string | null)[] | null, Date | string | null, Date | string | null, readonly (string | null)[] | null, readonly (string | null)[] | null, readonly (string | null)[] | null, number | null];
    row: { file_id: string; path: string; revision_id: string; changed_at: Date; length: number; terms: unknown; typed: boolean; together: boolean; holding: (number)[] | null; };
  };
  "select file_id, path, revision_id, excerpt from public.notesapp_search($1, $2, $3) /* not null: file_id, path, revision_id, excerpt */": {
    values: readonly [string | null, string | null, number | null];
    row: { file_id: string; path: string; revision_id: string; excerpt: string; };
  };
  "select file_id, revision_id, path, row_rule, markdown\n         from public.notesapp_stale_notes($1, $2, $3, $4, $5)\n         /* not null: file_id, revision_id, path, markdown */": {
    values: readonly [string | null, string | null, number | null, number | null, number | null];
    row: { file_id: string; revision_id: string; path: string; row_rule: number | null; markdown: string; };
  };
  "select folder from public.notesapp_note_folders($1) as folder /* not null: folder */": {
    values: readonly [string | null];
    row: { folder: string; };
  };
  "select folder.path,\n                count(f.id) filter (where not f.deleted) as live,\n                count(f.id) as all\n         from unnest($2::text[]) as folder(path)\n         left join files f on f.workspace_id = $1\n           and f.head_revision_id is not null\n           and starts_with(f.path, folder.path || '/')\n         group by folder.path /* not null: path, live, all */": {
    values: readonly [string | null, readonly (string | null)[] | null];
    row: { path: string; live: string; all: string; };
  };
  "select format($1, $2::text) as statement /* not null: statement */": {
    values: readonly [string | null, string | null];
    row: { statement: string; };
  };
  "select hosted_plan->'plan' as plan from accounts\n            where id = $1 and controls_revision = $2\n              and hosted_plan->>'controlsRevision' = controls_revision::text\n              and removed_at is null and state = 'enabled' and installation_role = 'member'": {
    values: readonly [string | null, string | number | bigint | null];
    row: { plan: unknown; };
  };
  "select id as \"renameId\", from_name as \"from\", to_name as \"to\", state,\n                started_at as \"startedAt\", expires_at as \"undoUntil\",\n                waiting, renamed, kept, undone, not_undone as \"notUndone\"\n         from public.notesapp_tag_renames($1, $2, $3)\n         /* not null: renameId, from, to, state, startedAt, undoUntil, waiting, renamed, kept, undone, notUndone */": {
    values: readonly [string | null, string | null, number | null];
    row: { renameId: string; from: string; to: string; state: string; startedAt: Date; undoUntil: Date; waiting: number; renamed: number; kept: number; undone: number; notUndone: number; };
  };
  "select id from auth_oauth_refresh_token\n    where token = $1 and revoked is not null and rotated_at is null": {
    values: readonly [string | null];
    row: { id: string; };
  };
  "select id from workspaces where id = $1": {
    values: readonly [string | null];
    row: { id: string; };
  };
  "select id, name, palettes from account_themes\n             where account_id = $1 order by created_at, id": {
    values: readonly [string | null];
    row: { id: string; name: string; palettes: unknown; };
  };
  "select id, since, period from notesapp_usage_analytics_allowed_accounts($1::uuid[]) /* not null: id, period */": {
    values: readonly [readonly (string | null)[] | null];
    row: { id: string; since: Date | null; period: string; };
  };
  "select installation_role, state from notesapp_account_standing($1) /* not null: installation_role, state */": {
    values: readonly [string | null];
    row: { installation_role: string; state: string; };
  };
  "select key, name, notes from public.notesapp_tags($1, $2, $3) /* not null: key, name, notes */": {
    values: readonly [string | null, string | null, number | null];
    row: { key: string; name: string; notes: number; };
  };
  "select last_cursor as high, transaction_timestamp() as now,\n      (select min(cursor) from sync_changes where workspace_id=$1) as oldest\n      from workspace_cursors where workspace_id=$1 /* not null: now */": {
    values: readonly [string | null];
    row: { high: string; now: Date; oldest: string | null; };
  };
  "select m.*, clock.zone as task_zone from notesapp_workspace_member_page($1, $2) with ordinality m\n         cross join lateral notesapp_task_clock($1, m.account_id, m.account_id) clock\n         order by m.ordinality /* not null: account_id, email, role, member_count, color_slot, owner_workspace_memberships, task_zone */": {
    values: readonly [string | null, string | null];
    row: { account_id: string; display_name: string | null; email: string; role: string; member_count: string; color_slot: number; owner_workspace_memberships: number; ordinality: string | null; task_zone: string; };
  };
  "select m.*, clock.zone as task_zone from notesapp_workspace_member_page($1, null, $2) m\n         cross join lateral notesapp_task_clock($1, m.account_id, m.account_id) clock /* not null: account_id, email, role, member_count, color_slot, owner_workspace_memberships, task_zone */": {
    values: readonly [string | null, string | null];
    row: { account_id: string; display_name: string | null; email: string; role: string; member_count: string; color_slot: number; owner_workspace_memberships: number; task_zone: string; };
  };
  "select m.account_id, min(m.created_at) as since\n       from memberships m join memberships owner using (workspace_id)\n       join workspaces w on w.id = owner.workspace_id and w.deleting_at is null\n       where owner.account_id = $1 and owner.role = 'owner' and m.account_id <> $1\n       group by m.account_id order by since, m.account_id /* not null: since */": {
    values: readonly [string | null];
    row: { account_id: string; since: Date; };
  };
  "select m.workspace_id from memberships m\n       join workspaces w on w.id = m.workspace_id and w.deleting_at is null\n       where m.account_id = $1 and m.role = 'owner'": {
    values: readonly [string | null];
    row: { workspace_id: string; };
  };
  "select member_limit from accounts where id = $1 and removed_at is null": {
    values: readonly [string | null];
    row: { member_limit: number | null; };
  };
  "select n.completed_at, a.standing,\n           (exists (select 1 from files where workspace_id = n.workspace_id and path = any($3::text[]))\n            or exists (select 1 from revisions where workspace_id = n.workspace_id and path = any($3::text[]))) as existing,\n           (n.attempted_at is null or n.attempted_at <= now() - interval '5 minutes') as retry_ready\n         from workspace_welcome_notes n\n         join workspaces w on w.id = n.workspace_id and w.personal\n         join memberships m on m.workspace_id = w.id and m.role = 'owner'\n         join accounts a on a.id = m.account_id\n         where n.workspace_id = $1 and a.id = $2 /* not null: existing, retry_ready */": {
    values: readonly [string | null, string | null, readonly (string | null)[] | null];
    row: { completed_at: Date | null; standing: "active" | "locked"; existing: boolean; retry_ready: boolean; };
  };
  "select n.file_id\n         from tag_rename_notes n\n         join tag_renames r on r.workspace_id = n.workspace_id and r.id = n.rename_id\n         where n.workspace_id = $1 and n.rename_id = $2 and n.file_id = $3\n           and n.state = $4 and r.state = $5\n         for update of n": {
    values: readonly [string | null, string | null, string | null, string | null, string | null];
    row: { file_id: string; };
  };
  "select name from pg_catalog.pg_timezone_names order by name /* not null: name */": {
    values: readonly [];
    row: { name: string; };
  };
  "select name, personal, icon_text, icon_color from workspaces where id = $1": {
    values: readonly [string | null];
    row: { name: string; personal: boolean; icon_text: string | null; icon_color: string | null; };
  };
  "select name, setting::int as milliseconds from pg_settings\n     where name in ('statement_timeout', 'lock_timeout')": {
    values: readonly [];
    row: { name: string | null; milliseconds: number | null; };
  };
  "select notes, attachments, skipped_files, skipped_kinds from public.archive_import_results where workspace_id = $1 and account_id = $2 and import_id = $3 /* not null: skipped_kinds[] */": {
    values: readonly [string | null, string | null, string | null];
    row: { notes: number; attachments: number; skipped_files: number; skipped_kinds: (string)[]; };
  };
  "select notes, read, average_length, zone from public.notesapp_search_state($1) /* not null: notes, read, average_length, zone */": {
    values: readonly [string | null];
    row: { notes: number; read: number; average_length: number; zone: string; };
  };
  "select notesapp_account_of($1) as account": {
    values: readonly [string | null];
    row: { account: string | null; };
  };
  "select notesapp_add_monthly_usage($1::date[], $2::uuid[],\n            $3::bigint[], $4::bigint[], $5::bigint[], $6::bigint[])": {
    values: readonly [readonly (Date | string | null)[] | null, readonly (string | null)[] | null, readonly (string | number | bigint | null)[] | null, readonly (string | number | bigint | null)[] | null, readonly (string | number | bigint | null)[] | null, readonly (string | number | bigint | null)[] | null];
    row: { notesapp_add_monthly_usage: string | null; };
  };
  "select notesapp_add_undo_room($1, $2, $3::bigint)": {
    values: readonly [string | null, string | null, string | number | bigint | null];
    row: { notesapp_add_undo_room: string | null; };
  };
  "select notesapp_add_usage($1, $2::bigint, $3::bigint)": {
    values: readonly [string | null, string | number | bigint | null, string | number | bigint | null];
    row: { notesapp_add_usage: string | null; };
  };
  "select notesapp_add_usage($1, $2::bigint, $3::bigint, true)": {
    values: readonly [string | null, string | number | bigint | null, string | number | bigint | null];
    row: { notesapp_add_usage: string | null; };
  };
  "select notesapp_admin_workspace_invite($1, $2, $3) as result": {
    values: readonly [string | null, string | null, boolean | null];
    row: { result: string | null; };
  };
  "select notesapp_allows_quota_cleanup($1) as enabled": {
    values: readonly [string | null];
    row: { enabled: boolean | null; };
  };
  "select notesapp_apply_registration_policy($1::registration_policy)": {
    values: readonly ["invitation" | "open" | null];
    row: { notesapp_apply_registration_policy: string | null; };
  };
  "select notesapp_bind_note_client($1, $2, $3, $4) as bound /* not null: bound */": {
    values: readonly [string | null, string | null, number | null, string | number | bigint | null];
    row: { bound: boolean; };
  };
  "select notesapp_change_workspace_member($1, $2, $3, $4) as outcome /* not null: outcome */": {
    values: readonly [string | null, string | null, string | null, boolean | null];
    row: { outcome: string; };
  };
  "select notesapp_check_filled_folder($1, $2)": {
    values: readonly [string | null, string | null];
    row: { notesapp_check_filled_folder: string | null; };
  };
  "select notesapp_claim_daily_run($1, $2::date) as claimed": {
    values: readonly [string | null, Date | string | null];
    row: { claimed: boolean | null; };
  };
  "select notesapp_claim_daily_run('oauth-clients', $1::date) as claimed": {
    values: readonly [Date | string | null];
    row: { claimed: boolean | null; };
  };
  "select notesapp_create_workspace($1, $2)": {
    values: readonly [string | null, string | null];
    row: { notesapp_create_workspace: string | null; };
  };
  "select notesapp_delete_workspace($1)": {
    values: readonly [string | null];
    row: { notesapp_delete_workspace: string | null; };
  };
  "select notesapp_disable_scheduled_account_removal()": {
    values: readonly [];
    row: { notesapp_disable_scheduled_account_removal: string | null; };
  };
  "select notesapp_dismiss_report($1) as closed /* not null: closed */": {
    values: readonly [string | null];
    row: { closed: boolean; };
  };
  "select notesapp_enabled_administrators() as held /* not null: held */": {
    values: readonly [];
    row: { held: number; };
  };
  "select notesapp_erase_workspace_batch($1, $2) as done": {
    values: readonly [string | null, number | null];
    row: { done: boolean | null; };
  };
  "select notesapp_expire_account_trials_listed() as ended /* not null: ended[] */": {
    values: readonly [];
    row: { ended: (string)[] | null; };
  };
  "select notesapp_finish_archive_import_delete($1, $2)": {
    values: readonly [string | null, string | null];
    row: { notesapp_finish_archive_import_delete: string | null; };
  };
  "select notesapp_folder_keeps_notes($1, $2, $3) as kept /* not null: kept */": {
    values: readonly [string | null, string | null, readonly (string | null)[] | null];
    row: { kept: boolean; };
  };
  "select notesapp_follow_folder($1, $2, $3, $4)": {
    values: readonly [string | null, string | null, string | null, string | null];
    row: { notesapp_follow_folder: string | null; };
  };
  "select notesapp_give_back_attempt($1)": {
    values: readonly [string | null];
    row: { notesapp_give_back_attempt: string | null; };
  };
  "select notesapp_has_account() as present /* not null: present */": {
    values: readonly [];
    row: { present: boolean; };
  };
  "select notesapp_invite($1, $2, $3, $4::timestamptz, $5) as created_at": {
    values: readonly [string | null, string | null, string | null, Date | string | null, boolean | null];
    row: { created_at: Date | null; };
  };
  "select notesapp_lock_account($1::uuid)": {
    values: readonly [string | null];
    row: { notesapp_lock_account: string | null; };
  };
  "select notesapp_lock_installation()": {
    values: readonly [];
    row: { notesapp_lock_installation: string | null; };
  };
  "select notesapp_mark_app_change($1, $2, $3)": {
    values: readonly [string | null, string | null, string | null];
    row: { notesapp_mark_app_change: string | null; };
  };
  "select notesapp_mark_removal_notice($1, $2, $3) as marked": {
    values: readonly [string | null, number | null, Date | string | null];
    row: { marked: boolean | null; };
  };
  "select notesapp_member_role($1) as role": {
    values: readonly [string | null];
    row: { role: string | null; };
  };
  "select notesapp_next_cursor($1) as cursor": {
    values: readonly [string | null];
    row: { cursor: string | null; };
  };
  "select notesapp_next_cursor($1) as cursor /* not null: cursor */": {
    values: readonly [string | null];
    row: { cursor: string; };
  };
  "select notesapp_note_workspace_erasure_failure($1) as attempts": {
    values: readonly [string | null];
    row: { attempts: number | null; };
  };
  "select notesapp_notice_access($1, $2) as workspaces /* not null: workspaces[] */": {
    values: readonly [string | null, string | null];
    row: { workspaces: (string)[] | null; };
  };
  "select notesapp_oauth_grant_allowed($1,$2) as allowed": {
    values: readonly [string | null, string | null];
    row: { allowed: boolean | null; };
  };
  "select notesapp_oauth_lock_pair($1, $2)": {
    values: readonly [string | null, string | null];
    row: { notesapp_oauth_lock_pair: boolean | null; };
  };
  "select notesapp_oauth_lock_pair($1,$2)": {
    values: readonly [string | null, string | null];
    row: { notesapp_oauth_lock_pair: boolean | null; };
  };
  "select notesapp_open_folder_again($1, $2, $3)": {
    values: readonly [string | null, string | null, number | null];
    row: { notesapp_open_folder_again: string | null; };
  };
  "select notesapp_open_handoff($1)": {
    values: readonly [string | null];
    row: { notesapp_open_handoff: Date | null; };
  };
  "select notesapp_operator_find_account($1) as account": {
    values: readonly [string | null];
    row: { account: string | null; };
  };
  "select notesapp_operator_promote($1) as account": {
    values: readonly [string | null];
    row: { account: string | null; };
  };
  "select notesapp_prune_attempts($1) as removed": {
    values: readonly [Date | string | null];
    row: { removed: number | null; };
  };
  "select notesapp_prune_challenges($1) as removed": {
    values: readonly [Date | string | null];
    row: { removed: number | null; };
  };
  "select notesapp_prune_streams() as removed": {
    values: readonly [];
    row: { removed: number | null; };
  };
  "select notesapp_register_account($1, $2, $3, $4, $5, $6, $7::bigint,\n             $8::account_standing, $9::bigint, $10::bigint, $11::bigint, $12::bigint, $13::bigint, $14, $15, $16::jsonb) as account": {
    values: readonly [string | null, string | null, string | null, string | null, string | null, string | null, string | number | bigint | null, "active" | "locked" | null, string | number | bigint | null, string | number | bigint | null, string | number | bigint | null, string | number | bigint | null, string | number | bigint | null, boolean | null, boolean | null, unknown];
    row: { account: string | null; };
  };
  "select notesapp_registration_policy()::text as policy": {
    values: readonly [];
    row: { policy: string | null; };
  };
  "select notesapp_release_archive_job($1)": {
    values: readonly [string | null];
    row: { notesapp_release_archive_job: string | null; };
  };
  "select notesapp_release_removal_notice($1, $2, $3) as released": {
    values: readonly [string | null, number | null, Date | string | null];
    row: { released: boolean | null; };
  };
  "select notesapp_release_stream($1)": {
    values: readonly [string | null];
    row: { notesapp_release_stream: string | null; };
  };
  "select notesapp_remake_workspace($1, $2) as outcome": {
    values: readonly [string | null, string | null];
    row: { outcome: string | null; };
  };
  "select notesapp_remove_account($1)": {
    values: readonly [string | null];
    row: { notesapp_remove_account: string | null; };
  };
  "select notesapp_remove_due_account($1) as removed": {
    values: readonly [string | null];
    row: { removed: boolean | null; };
  };
  "select notesapp_remove_pending_identities($1) as removed": {
    values: readonly [Date | string | null];
    row: { removed: number | null; };
  };
  "select notesapp_renew_archive_job($1, $2) as renewed": {
    values: readonly [string | null, number | null];
    row: { renewed: boolean | null; };
  };
  "select notesapp_renew_stream($1, $2) as renewed": {
    values: readonly [string | null, number | null];
    row: { renewed: boolean | null; };
  };
  "select notesapp_reserve_stream($1, $2, $3, $4, $5) as reserved": {
    values: readonly [string | null, string | null, string | null, number | null, number | null];
    row: { reserved: boolean | null; };
  };
  "select notesapp_reserved_workspace_id($1) as reserved": {
    values: readonly [string | null];
    row: { reserved: boolean | null; };
  };
  "select notesapp_retry_archive_import_delete($1, $2, $3)": {
    values: readonly [string | null, string | null, Date | string | null];
    row: { notesapp_retry_archive_import_delete: string | null; };
  };
  "select notesapp_revoke_api_key($1) as revoked /* not null: revoked */": {
    values: readonly [string | null];
    row: { revoked: boolean; };
  };
  "select notesapp_revoke_connected_app($1) as revoked /* not null: revoked */": {
    values: readonly [string | null];
    row: { revoked: boolean; };
  };
  "select notesapp_revoke_invitation($1) as revoked": {
    values: readonly [string | null];
    row: { revoked: boolean | null; };
  };
  "select notesapp_revoke_other_sessions($1) as ended": {
    values: readonly [string | null];
    row: { ended: number | null; };
  };
  "select notesapp_revoke_session($1) as revoked /* not null: revoked */": {
    values: readonly [string | null];
    row: { revoked: boolean; };
  };
  "select notesapp_session_account($1) as account": {
    values: readonly [string | null];
    row: { account: string | null; };
  };
  "select notesapp_set_account_controls($1, $2::bigint,\n         $3::account_standing, $4::timestamptz, $5::bigint, $6::bigint,\n         $7::bigint, $8::bigint, $9, $10, $11::integer, $12::jsonb) as outcome /* not null: outcome */": {
    values: readonly [string | null, string | number | bigint | null, "active" | "locked" | null, Date | string | null, string | number | bigint | null, string | number | bigint | null, string | number | bigint | null, string | number | bigint | null, boolean | null, boolean | null, number | null, unknown];
    row: { outcome: string; };
  };
  "select notesapp_set_account_limit($1, $2::bigint)": {
    values: readonly [string | null, string | number | bigint | null];
    row: { notesapp_set_account_limit: string | null; };
  };
  "select notesapp_set_account_state($1, $2::account_state)": {
    values: readonly [string | null, "enabled" | "disabled" | null];
    row: { notesapp_set_account_state: string | null; };
  };
  "select notesapp_set_hosted_plan($1, $2::bigint, $3::account_standing,\n            $4::timestamptz, $5::bigint, $6::bigint, $7::bigint, $8::bigint,\n            $9, $10, $11::integer, $12::jsonb, $13::bigint, $14::jsonb, $15::bigint) as outcome /* not null: outcome */": {
    values: readonly [string | null, string | number | bigint | null, "active" | "locked" | null, Date | string | null, string | number | bigint | null, string | number | bigint | null, string | number | bigint | null, string | number | bigint | null, boolean | null, boolean | null, number | null, unknown, string | number | bigint | null, unknown, string | number | bigint | null];
    row: { outcome: string; };
  };
  "select notesapp_set_installation_role($1, $2::installation_role)": {
    values: readonly [string | null, "administrator" | "member" | null];
    row: { notesapp_set_installation_role: string | null; };
  };
  "select notesapp_set_legal_document($1, $2::legal_document_kind, $3, $4, $5)": {
    values: readonly [string | null, "text" | "address" | null, string | null, string | null, string | null];
    row: { notesapp_set_legal_document: string | null; };
  };
  "select notesapp_set_mail_settings($1, $2, $3::mail_security, $4, $5, $6)": {
    values: readonly [string | null, number | null, "tls" | "starttls" | "none" | null, string | null, string | null, string | null];
    row: { notesapp_set_mail_settings: string | null; };
  };
  "select notesapp_set_profile_name($1)": {
    values: readonly [string | null];
    row: { notesapp_set_profile_name: string | null; };
  };
  "select notesapp_set_registration_policy($1::registration_policy)": {
    values: readonly ["invitation" | "open" | null];
    row: { notesapp_set_registration_policy: string | null; };
  };
  "select notesapp_switch_feature($1, $2)": {
    values: readonly [string | null, string | null];
    row: { notesapp_switch_feature: string | null; };
  };
  "select notesapp_take_down_publication($1) as taken": {
    values: readonly [string | null];
    row: { taken: boolean | null; };
  };
  "select notesapp_task_source_client($1) as id": {
    values: readonly [string | null];
    row: { id: string | null; };
  };
  "select notesapp_usage_analytics_allowed($1) as allowed": {
    values: readonly [string | null];
    row: { allowed: boolean | null; };
  };
  "select notesapp_use_challenge($1, $2) as first": {
    values: readonly [string | null, Date | string | null];
    row: { first: boolean | null; };
  };
  "select notesapp_use_undo_room($1, $2, $3::bigint) as used\n         /* not null: used */": {
    values: readonly [string | null, string | null, string | number | bigint | null];
    row: { used: boolean; };
  };
  "select notesapp_workspace_access($1) as access": {
    values: readonly [string | null];
    row: { access: string | null; };
  };
  "select notesapp_workspace_invitation_enabled($1) as enabled": {
    values: readonly [string | null];
    row: { enabled: boolean | null; };
  };
  "select notesapp_workspace_invitation_enabled($1) as enabled,\n                seats.member_limit, seats.members_used, seats.pending_invites,\n                page.*\n           from (select * from notesapp_workspace_seat_preview($1, '{}', false)\n                  limit 1) seats\n           left join (\n             select m.*, clock.zone as task_zone\n               from notesapp_workspace_member_page($1, $2) with ordinality m\n               cross join lateral\n                 notesapp_task_clock($1, m.account_id, m.account_id) clock\n              limit $3\n           ) page on true\n          order by page.ordinality /* not null: enabled, members_used, pending_invites */": {
    values: readonly [string | null, string | null, string | number | bigint | null];
    row: { enabled: boolean; member_limit: number | null; members_used: number; pending_invites: number; account_id: string | null; display_name: string | null; email: string | null; role: string | null; member_count: string | null; color_slot: number | null; owner_workspace_memberships: number | null; ordinality: string | null; task_zone: string | null; };
  };
  "select notesapp_workspace_live_collaboration($1) as enabled /* not null: enabled */": {
    values: readonly [string | null];
    row: { enabled: boolean; };
  };
  "select nullif(current_setting('notesapp.account_id', true), '') as value": {
    values: readonly [];
    row: { value: string | null; };
  };
  "select object_key as key, action, session_id as \"sessionId\", retirement_observed_at as \"observedAt\", retirement_delete_started as \"deleteStarted\" from notesapp_due_archive_import_deletes($1, $2, $3) /* not null: key, action, deleteStarted */": {
    values: readonly [Date | string | null, string | null, boolean | null];
    row: { key: string; action: string; sessionId: string | null; observedAt: Date | null; deleteStarted: boolean; };
  };
  "select object_key as key, session_id as \"sessionId\"\n           from notesapp_due_archive_multiparts($1) /* not null: key, sessionId */": {
    values: readonly [string | null];
    row: { key: string; sessionId: string; };
  };
  "select object_key as key, session_id as \"sessionId\", ready\n           from notesapp_archive_multipart_sessions($1) /* not null: key, sessionId, ready */": {
    values: readonly [string | null];
    row: { key: string; sessionId: string; ready: boolean; };
  };
  "select page.*,\n            (select count(*)::int from memberships tally where tally.workspace_id = page.id) as member_count,\n            case when page.role <> 'owner' and page.owner_account_id is not null then\n              (select coalesce(member.display_name, member.email)\n                 from notesapp_workspace_member_page(page.id, null, page.owner_account_id) member) end as owner_name\n           from (\n             select w.id, w.name, w.personal, w.icon_text, w.icon_color,\n                    notesapp_member_role(w.id) as role,\n                    (select owner.account_id from memberships owner\n                      where owner.workspace_id = w.id and owner.role = 'owner' limit 1) as owner_account_id\n               from memberships m\n               join workspaces w on w.id = m.workspace_id\n              where m.account_id = $1\n                and ($2::boolean is null or w.personal < $2\n                  or (w.personal = $2 and (w.name, w.id) > ($3::text, $4::uuid)))\n              order by w.personal desc, w.name asc, w.id asc\n              limit $5\n           ) page\n           order by page.personal desc, page.name asc, page.id asc /* not null: role, member_count */": {
    values: readonly [string | null, boolean | null, string | null, string | null, string | number | bigint | null];
    row: { id: string; name: string; personal: boolean; icon_text: string | null; icon_color: string | null; role: string; owner_account_id: string | null; member_count: number; owner_name: string | null; };
  };
  "select password_digest from public.publications where workspace_id = $1 and id = $2": {
    values: readonly [string | null, string | null];
    row: { password_digest: string | null; };
  };
  "select pg_advisory_lock($1::bigint)": {
    values: readonly [string | number | bigint | null];
    row: { pg_advisory_lock: string | null; };
  };
  "select pg_advisory_lock(hashtext($1), hashtext($2))": {
    values: readonly [string | null, string | null];
    row: { pg_advisory_lock: string | null; };
  };
  "select pg_advisory_lock(hashtext($1)::bigint)": {
    values: readonly [string | null];
    row: { pg_advisory_lock: string | null; };
  };
  "select pg_advisory_unlock(hashtext($1), hashtext($2))": {
    values: readonly [string | null, string | null];
    row: { pg_advisory_unlock: boolean | null; };
  };
  "select pg_advisory_unlock(hashtext($1)::bigint)": {
    values: readonly [string | null];
    row: { pg_advisory_unlock: boolean | null; };
  };
  "select pg_advisory_xact_lock(hashtext($1::text)::bigint)": {
    values: readonly [string | null];
    row: { pg_advisory_xact_lock: string | null; };
  };
  "select pg_advisory_xact_lock(hashtext('notesapp:oauth-client-bound')::bigint)": {
    values: readonly [];
    row: { pg_advisory_xact_lock: string | null; };
  };
  "select pg_try_advisory_lock(hashtext($1)::bigint) as taken": {
    values: readonly [string | null];
    row: { taken: boolean | null; };
  };
  "select pg_try_advisory_xact_lock(hashtext('notesapp:oauth-client-expiry')::bigint) as held": {
    values: readonly [];
    row: { held: boolean | null; };
  };
  "select pg_try_advisory_xact_lock(hashtextextended('notesapp:export:' || $1::uuid::text, 0)) as acquired": {
    values: readonly [string | null];
    row: { acquired: boolean | null; };
  };
  "select pid, backend_start::text as started from pg_stat_activity where pid = pg_backend_pid() /* not null: pid, started */": {
    values: readonly [];
    row: { pid: number; started: string; };
  };
  "select pid, backend_start::text as started,\n              case when current_setting('transaction_timeout', true) is not null\n                   then set_config('transaction_timeout', $1, true)\n                   when current_setting('client_connection_check_interval', true) is not null\n                   then set_config('client_connection_check_interval', '100ms', true) end\n       from pg_stat_activity where pid = pg_backend_pid() /* not null: pid, started */": {
    values: readonly [string | null];
    row: { pid: number; started: string; case: string | null; };
  };
  "select public.begin_dispatch($1) as dispatch": {
    values: readonly [string | null];
    row: { dispatch: unknown; };
  };
  "select public.cancel_receipt_resend($1)": {
    values: readonly [string | null];
    row: { cancel_receipt_resend: string | null; };
  };
  "select public.claim_deliveries($1::text[],$2) as token": {
    values: readonly [readonly (string | null)[] | null, boolean | null];
    row: { token: string | null; };
  };
  "select public.compute_schedules() as count": {
    values: readonly [];
    row: { count: number | null; };
  };
  "select public.notesapp_accepts_hosted_plan_writer($1) as accepted /* not null: accepted */": {
    values: readonly [string | number | bigint | null];
    row: { accepted: boolean; };
  };
  "select public.notesapp_acquire_archive_delete_claim($1, $2, $3) as held /* not null: held */": {
    values: readonly [string | null, string | null, number | null];
    row: { held: boolean; };
  };
  "select public.notesapp_archive_delete_session($1) as \"sessionId\"": {
    values: readonly [string | null];
    row: { sessionId: string | null; };
  };
  "select public.notesapp_attempt_archive_multipart($1, $2)": {
    values: readonly [string | null, string | null];
    row: { notesapp_attempt_archive_multipart: string | null; };
  };
  "select public.notesapp_claim_archive_retirement_delete($1, $2, $3) as claimed": {
    values: readonly [string | null, Date | string | null, Date | string | null];
    row: { claimed: boolean | null; };
  };
  "select public.notesapp_claim_hosted_plan_writer()::text as epoch": {
    values: readonly [];
    row: { epoch: string | null; };
  };
  "select public.notesapp_cleanup_tag_renames($1) as removed /* not null: removed */": {
    values: readonly [number | null];
    row: { removed: number; };
  };
  "select public.notesapp_confirm_archive_upload($1, $2, $3, $4) as confirmed": {
    values: readonly [string | null, string | null, string | null, string | null];
    row: { confirmed: boolean | null; };
  };
  "select public.notesapp_defer_archive_multipart($1, $2, $3, $4)": {
    values: readonly [string | null, string | null, string | null, string | number | bigint | null];
    row: { notesapp_defer_archive_multipart: string | null; };
  };
  "select public.notesapp_drop_deleted_terms() as more /* not null: more */": {
    values: readonly [];
    row: { more: boolean; };
  };
  "select public.notesapp_finish_archive_multipart($1, $2, $3, $4, $5)": {
    values: readonly [string | null, string | null, string | null, string | null, string | null];
    row: { notesapp_finish_archive_multipart: string | null; };
  };
  "select public.notesapp_freeze_snapshot_tasks($1,$2)": {
    values: readonly [string | null, Date | string | null];
    row: { notesapp_freeze_snapshot_tasks: string | null; };
  };
  "select public.notesapp_hold_archive_delete_claim($1, $2) as held": {
    values: readonly [string | null, string | null];
    row: { held: boolean | null; };
  };
  "select public.notesapp_hold_archive_job($1, $2) as held /* not null: held */": {
    values: readonly [string | null, string | null];
    row: { held: boolean; };
  };
  "select public.notesapp_hold_task_archive_job($1, $2) as held": {
    values: readonly [string | null, string | null];
    row: { held: boolean | null; };
  };
  "select public.notesapp_keep_archive_intake($1, $2, $3, $4, $5, $6) as kept": {
    values: readonly [string | null, string | null, string | null, Date | string | null, Date | string | null, readonly (string | null)[] | null];
    row: { kept: boolean | null; };
  };
  "select public.notesapp_move_tag_rename($1, $2, $3, $4) as refusal": {
    values: readonly [string | null, string | null, string | null, number | null];
    row: { refusal: string | null; };
  };
  "select public.notesapp_notes_to_read($1) as notes /* not null: notes */": {
    values: readonly [string | null];
    row: { notes: number; };
  };
  "select public.notesapp_queue_expired_archive_intakes($1, $2, $3, $4, $5) as key /* not null: key */": {
    values: readonly [unknown, Date | string | null, Date | string | null, readonly (string | null)[] | null, boolean | null];
    row: { key: string; };
  };
  "select public.notesapp_queue_orphaned_archive_intake($1, $2, $3, $4, $5, $6) as queued": {
    values: readonly [string | null, string | null, string | null, string | null, string | null, readonly (string | null)[] | null];
    row: { queued: boolean | null; };
  };
  "select public.notesapp_record_archive_part_activity($1, $2)": {
    values: readonly [string | null, string | null];
    row: { notesapp_record_archive_part_activity: string | null; };
  };
  "select public.notesapp_release_archive_delete_claim($1, $2)": {
    values: readonly [string | null, string | null];
    row: { notesapp_release_archive_delete_claim: string | null; };
  };
  "select public.notesapp_release_archive_job($1)": {
    values: readonly [string | null];
    row: { notesapp_release_archive_job: string | null; };
  };
  "select public.notesapp_release_hosted_plan_writer($1, $2) as released": {
    values: readonly [string | number | bigint | null, string | null];
    row: { released: boolean | null; };
  };
  "select public.notesapp_renew_archive_delete_claim($1, $2, $3) as held /* not null: held */": {
    values: readonly [string | null, string | null, number | null];
    row: { held: boolean; };
  };
  "select public.notesapp_report_publication($1, $2, $3, $4)": {
    values: readonly [string | null, string | null, string | null, string | null];
    row: { notesapp_report_publication: string | null; };
  };
  "select public.notesapp_save_archive_multipart_page($1, $2, $3, $4, $5, $6, $7)": {
    values: readonly [string | null, string | number | bigint | null, string | null, string | null, boolean | null, unknown, string | number | bigint | null];
    row: { notesapp_save_archive_multipart_page: string | null; };
  };
  "select public.notesapp_schema_version() as version": {
    values: readonly [];
    row: { version: number | null; };
  };
  "select public.notesapp_settle_search_words($1) as more /* not null: more */": {
    values: readonly [number | null];
    row: { more: boolean; };
  };
  "select public.notesapp_start_tag_rename($1, $2, $3, $4, $5, $6, $7, $8, $9) as refusal": {
    values: readonly [string | null, string | null, string | null, string | null, string | null, string | null, number | null, number | null, number | null];
    row: { refusal: string | null; };
  };
  "select public.notesapp_unlock_task_archive_job($1) as released": {
    values: readonly [string | null];
    row: { released: boolean | null; };
  };
  "select public.notification_delivery_health() as health": {
    values: readonly [];
    row: { health: unknown; };
  };
  "select public.plan_due_schedules() as count": {
    values: readonly [];
    row: { count: number | null; };
  };
  "select public.record_delivery_result($1, $2, $3, $4, $5, $6, $7)": {
    values: readonly [string | null, string | null, number | null, string | null, number | null, string | null, boolean | null];
    row: { record_delivery_result: string | null; };
  };
  "select public.record_notification_receipt($1)": {
    values: readonly [string | null];
    row: { record_notification_receipt: string | null; };
  };
  "select public.start_receipt_resend($1) as started": {
    values: readonly [string | null];
    row: { started: boolean | null; };
  };
  "select publication_id as \"publicationId\", scope_path as path, closed\n         from notesapp_folder_links($1)\n         /* not null: publicationId, path, closed */": {
    values: readonly [string | null];
    row: { publicationId: string; path: string; closed: boolean; };
  };
  "select published_transfer_bytes::text as published_transfer_bytes,\n                  download_bytes::text as download_bytes,\n                  object_writes::text as object_writes,\n                  object_reads::text as object_reads\n             from notesapp_operator_totals($1::date)": {
    values: readonly [Date | string | null];
    row: { published_transfer_bytes: string | null; download_bytes: string | null; object_writes: string | null; object_reads: string | null; };
  };
  "select r.id, r.client_id, r.user_id, r.rotated_at,\n      coalesce(r.rotation_replay_response is not null\n        and r.rotation_replay_expires_at > $2::timestamptz + make_interval(secs => $3), false) as repeats,\n      coalesce((select bool_and(s.used_at is null and s.revoked is null)\n        from auth_oauth_refresh_token s\n        where s.client_id = r.client_id and s.user_id = r.user_id and s.id <> r.id\n          and s.authorization_code_id = r.authorization_code_id\n          and s.created_at >= r.rotated_at), false) as unreceived\n    from auth_oauth_refresh_token r where r.token = $1 and r.revoked is not null\n      and r.rotated_at is not null and r.expires_at > $2::timestamptz /* not null: rotated_at, repeats, unreceived */": {
    values: readonly [string | null, Date | string | null, number | null];
    row: { id: string; client_id: string; user_id: string; rotated_at: Date; repeats: boolean; unreceived: boolean; };
  };
  "select request_digest,(outcome->'taskResult') || coalesce(outcome->'taskResultDetails','{}'::jsonb) as value\n     from mutation_receipts where workspace_id=$1 and actor_account_id=$2 and mutation_id=$3": {
    values: readonly [string | null, string | null, string | null];
    row: { request_digest: string; value: unknown; };
  };
  "select request_digest,outcome->'emptiedTaskTrash' as result from mutation_receipts where workspace_id=$1 and actor_account_id=$2 and mutation_id=$3": {
    values: readonly [string | null, string | null, string | null];
    row: { request_digest: string; result: unknown; };
  };
  "select resources = array[$2::text] as matches\n        from auth_oauth_refresh_token where token = $1": {
    values: readonly [string | null, string | null];
    row: { matches: boolean | null; };
  };
  "select s.file_id, coalesce(part.body, s.body) as body\n       from search_index s\n       left join lateral (\n         with pieces as materialized (\n           select cut.at, cut.piece[1] as piece,\n                  cut.piece[1] || lead(cut.piece[1], 1, '') over (order by cut.at) as seen\n           from regexp_matches(s.body, '.{1,120}', 'g')\n             with ordinality as cut(piece, at)\n         ), chunks as (\n           select pieces.at / 16 as at\n           from pieces\n           group by 1\n           order by (\n             select count(*) from unnest($3::text[]) as asked(pattern)\n             where string_agg(pieces.piece, '' order by pieces.at)\n               ~ (asked.pattern collate \"C\")\n           ) desc, 1\n           limit 8\n         ), best as (\n           select pieces.at\n           from pieces join chunks on chunks.at = pieces.at / 16\n           order by (\n             select sum(case\n               when pieces.seen !~ (asked.pattern collate \"C\") then 0\n               when pieces.seen ~ ('(?<![[:alnum:]])(?:' || asked.pattern || ')' collate \"C\") then 1\n               else 0.1 end)\n             from unnest($3::text[]) as asked(pattern)\n           ) desc, pieces.at\n           limit 1\n         )\n         select string_agg(pieces.piece, '' order by pieces.at) as body\n         from pieces, best\n         where pieces.at between best.at - 1 and best.at + 4\n       ) part on length(s.body) > $4\n       where s.workspace_id = $1 and s.file_id = any($2::uuid[]) /* not null: file_id, body */": {
    values: readonly [string | null, readonly (string | null)[] | null, readonly (string | null)[] | null, number | null];
    row: { file_id: string; body: string; };
  };
  "select scope, version::text, key_marker as \"keyMarker\", upload_id_marker as \"uploadIdMarker\", client_order as \"clientOrder\"\n           from notesapp_next_archive_multipart_scan($1) /* not null: scope, version, clientOrder */": {
    values: readonly [string | null];
    row: { scope: string; version: string; keyMarker: string | null; uploadIdMarker: string | null; clientOrder: boolean; };
  };
  "select set_config('notesapp.account_id', $1, true)": {
    values: readonly [string | null];
    row: { set_config: string | null; };
  };
  "select set_config('notesapp.operator', 'on', true)": {
    values: readonly [];
    row: { set_config: string | null; };
  };
  "select set_config('statement_timeout', $1, $2)": {
    values: readonly [string | null, boolean | null];
    row: { set_config: string | null; };
  };
  "select si.file_id, si.revision_id, r.path, f.kind, r.deleted, si.payload\n      from snapshot_items si\n      left join files f on f.workspace_id = si.workspace_id and f.id = si.file_id\n      left join revisions r on r.workspace_id=si.workspace_id and r.id=si.revision_id\n      where si.token_hash = $1 and si.ordinal >= $2\n      order by si.ordinal\n      limit $3": {
    values: readonly [string | null, number | null, string | number | bigint | null];
    row: { file_id: string | null; revision_id: string | null; path: string | null; kind: "note" | "attachment" | null; deleted: boolean | null; payload: unknown; };
  };
  "select standing from notesapp_account_usage($1) /* not null: standing */": {
    values: readonly [string | null];
    row: { standing: string; };
  };
  "select state, other_disk_bytes from notesapp_reserve_archive_job($1, $2, $3, $4, $5, $6)": {
    values: readonly [string | null, string | null, number | null, number | null, number | null, string | number | bigint | null];
    row: { state: string | null; other_disk_bytes: string | null; };
  };
  "select term, inside, near from public.notesapp_search_words($1, $2, $3, $4, $5) /* not null: term, inside, inside[], near, near[] */": {
    values: readonly [string | null, readonly (string | null)[] | null, readonly (boolean | null)[] | null, readonly (boolean | null)[] | null, number | null];
    row: { term: string; inside: (string)[]; near: (string)[]; };
  };
  "select terms_version, privacy_version, accepted_at\n             from account_consents where account_id = $1 for update": {
    values: readonly [string | null];
    row: { terms_version: string; privacy_version: string; accepted_at: Date; };
  };
  "select to_regprocedure('public.plan_due_schedules()') is not null as installed": {
    values: readonly [];
    row: { installed: boolean | null; };
  };
  "select used_bytes, limit_bytes from notesapp_account_usage($1) /* not null: used_bytes, limit_bytes */": {
    values: readonly [string | null];
    row: { used_bytes: string; limit_bytes: string; };
  };
  "select used_bytes, limit_bytes, text_bytes, text_limit_bytes, standing\n       from notesapp_account_usage($1) /* not null: used_bytes, limit_bytes, text_bytes, standing */": {
    values: readonly [string | null];
    row: { used_bytes: string; limit_bytes: string; text_bytes: string; text_limit_bytes: string | null; standing: string; };
  };
  "select workspace_id from public.notesapp_publication_by_token($1)\n            where revoked_at is null and (expires_at is null or expires_at > now())": {
    values: readonly [string | null];
    row: { workspace_id: string | null; };
  };
  "select workspace_id, notesapp_member_role(workspace_id) as role\n             from memberships where account_id = $1 order by workspace_id /* not null: role */": {
    values: readonly [string | null];
    row: { workspace_id: string; role: string; };
  };
  "select workspace_id, owner_account_id from public.notesapp_publication_by_token($1)": {
    values: readonly [string | null];
    row: { workspace_id: string | null; owner_account_id: string | null; };
  };
  "select zone from public.notesapp_search_state($1) /* not null: zone */": {
    values: readonly [string | null];
    row: { zone: string; };
  };
  "update account_consents\n                    set terms_version = $2, privacy_version = $3,\n                        accepted_at = now()\n                  where account_id = $1 and terms_version = $4\n                    and privacy_version = $5\n                  returning account_id": {
    values: readonly [string | null, string | null, string | null, string | null, string | null];
    row: { account_id: string; };
  };
  "update account_preferences set theme=$2, theme_family=$3, spell_check=$4,\n            time_zone=$5, time_zone_automatic=$6, automatic_reminder_minutes=$7,\n            task_all_workspaces=$8, task_show_name=$9, task_list_sorts=$10,\n            start_view=$11, usage_analytics=$12, display=display || $13::jsonb,\n            updated_at=now() where account_id=$1": {
    values: readonly [string | null, string | null, string | null, boolean | null, string | null, boolean | null, number | null, boolean | null, boolean | null, unknown, string | null, boolean | null, unknown];
    row: {  };
  };
  "update account_preferences set theme_family = default, updated_at = now()\n             where account_id = $1 and theme_family = $2": {
    values: readonly [string | null, string | null];
    row: {  };
  };
  "update account_preferences set time_zone=$2 where time_zone=$1": {
    values: readonly [string | null, string | null];
    row: {  };
  };
  "update auth_oauth_refresh_token\n      set rotation_replay_response = null, rotation_replay_expires_at = null\n    where token = $1 and client_id = $2 and rotation_replay_response is not null": {
    values: readonly [string | null, string | null];
    row: {  };
  };
  "update auth_oauth_refresh_token s\n      set revoked = date_trunc('second', $2::timestamptz), rotated_at = date_trunc('second', $2::timestamptz)\n    from auth_oauth_refresh_token r\n    where r.id = $1 and s.client_id = r.client_id and s.user_id = r.user_id and s.id <> r.id\n      and s.authorization_code_id = r.authorization_code_id and s.created_at >= r.rotated_at\n    returning s.id": {
    values: readonly [string | null, Date | string | null];
    row: { id: string; };
  };
  "update auth_oauth_refresh_token s set revoked = clock_timestamp()\n    from auth_oauth_refresh_token r\n    where r.token = $1 and r.client_id = $2 and r.rotated_at is not null\n      and s.client_id = r.client_id and s.user_id = r.user_id and s.id <> r.id\n      and s.authorization_code_id = r.authorization_code_id and s.created_at >= r.rotated_at\n      and s.revoked is null and s.used_at is null\n    returning s.id": {
    values: readonly [string | null, string | null];
    row: { id: string; };
  };
  "update auth_oauth_refresh_token set revoked = null, rotated_at = null,\n      rotation_replay_response = null, rotation_replay_expires_at = null where id = $1": {
    values: readonly [string | null];
    row: {  };
  };
  "update auth_oauth_refresh_token set revoked=clock_timestamp() where token=$1 and client_id=$2 and revoked is null returning id": {
    values: readonly [string | null, string | null];
    row: { id: string; };
  };
  "update auth_oauth_refresh_token set rotation_replay_response = null\n          where client_id = $1 and user_id = $2\n            and rotation_replay_response is not null and rotation_replay_expires_at <= $3": {
    values: readonly [string | null, string | null, Date | string | null];
    row: {  };
  };
  "update notification_channels set name=$3,public_config=$4,sealed_config=$5,\n        enabled=$6,show_task_name=$7,revision=$8,disabled_reason=$9,failure_count=$10 where account_id=$1 and id=$2": {
    values: readonly [string | null, string | null, string | null, unknown, string | null, boolean | null, boolean | null, number | null, string | null, number | null];
    row: {  };
  };
  "update public.archive_import_uploads set committed_files = $5, total_files = $6, archive_digest = $7\n           where workspace_id = $1 and account_id = $2 and import_id = $3\n             and not closed and committed_files = $4 and (total_files is null or total_files = $6)": {
    values: readonly [string | null, string | null, string | null, number | null, number | null, number | null, string | null];
    row: {  };
  };
  "update public.archive_import_uploads set generation = $4 where workspace_id = $1 and account_id = $2 and import_id = $3 and not closed returning generation": {
    values: readonly [string | null, string | null, string | null, string | null];
    row: { generation: string | null; };
  };
  "update task_reminders set occurrence_id = $4, spent = $5\n        where workspace_id = $1 and task_id = $2 and id = $3": {
    values: readonly [string | null, string | null, string | null, string | null, boolean | null];
    row: {  };
  };
  "update task_reminders set occurrence_id=$3\n         where workspace_id=$1 and task_id=$2 and id=any($4::uuid[])": {
    values: readonly [string | null, string | null, string | null, readonly (string | null)[] | null];
    row: {  };
  };
  "update task_reminders set spent = false\n      where workspace_id = $1 and task_id = $2 and kind <> 'absolute' and spent": {
    values: readonly [string | null, string | null];
    row: {  };
  };
  "update task_reminders set spent = true where workspace_id = $1\n            and task_id = $2 and id = any($3::uuid[])": {
    values: readonly [string | null, string | null, readonly (string | null)[] | null];
    row: {  };
  };
  "update workspace_welcome_notes\n         set completed_at = case when $2::text is null then now() else null end,\n             failure_code = $2, attempted_at = now()\n         where workspace_id = $1 and completed_at is null": {
    values: readonly [string | null, string | null];
    row: {  };
  };
  "update workspaces set icon_text = $2, icon_color = $3 where id = $1": {
    values: readonly [string | null, string | null, string | null];
    row: {  };
  };
  "update workspaces set name = $2 where id = $1": {
    values: readonly [string | null, string | null];
    row: {  };
  };
  "with actor as materialized (\n           select set_config('notesapp.account_id', $1, true) as account\n         )\n         select public.notesapp_fill_note_tags($2, $3)\n         from actor where actor.account <> ''": {
    values: readonly [string | null, string | null, unknown];
    row: { notesapp_fill_note_tags: string | null; };
  };
  "with actor as materialized (\n         select set_config('notesapp.account_id', $1, true) as account\n       )\n       select public.notesapp_fill_search_rows($2, $3)\n       from actor where actor.account <> ''": {
    values: readonly [string | null, string | null, unknown];
    row: { notesapp_fill_search_rows: number | null; };
  };
  "with closed as (\n         update public.archive_import_uploads set closed = true, parts = null, previous_parts = '[]', generation = null\n           where workspace_id = $1 and account_id = $2 and import_id = $3\n             and (not $5 or committed_files = 0) returning session_id\n       ), queued as (\n         insert into public.archive_import_deletes (workspace_id, account_id, object_key, action, session_id, due_at)\n         select $1, $2, $4, action, case when action = 'session' then session_id end,\n           clock_timestamp() + interval '1 hour' from closed, unnest(array['session','marker','object']) as action\n         on conflict do nothing\n       )\n       select exists (select 1 from closed) as closed": {
    values: readonly [string | null, string | null, string | null, string | null, boolean | null];
    row: { closed: boolean | null; };
  };
  "with recursive accepted(id) as (\n           select head_revision_id\n             from public.files\n            where workspace_id = $1 and id = $2 and deleted = false\n           union\n           select parent.parent_id\n             from accepted current\n             join public.revision_parents parent\n               on parent.workspace_id = $1 and parent.child_id = current.id\n         )\n         select exists(\n           select 1 from accepted where id = $3\n         ) as accepted": {
    values: readonly [string | null, string | null, string | null];
    row: { accepted: boolean | null; };
  };
  "with recursive chain as (\n           select r.workspace_id, r.id, r.deleted, r.content_digest, 0 as depth\n           from revisions r\n           where r.workspace_id = $1 and r.id = $2\n           union all\n           select p.workspace_id, p.id, p.deleted, p.content_digest,\n                  chain.depth + 1\n           from chain\n           join revision_parents rp\n             on rp.workspace_id = chain.workspace_id\n            and rp.child_id = chain.id\n            and rp.ordinal = 0\n           join revisions p\n             on p.workspace_id = rp.workspace_id and p.id = rp.parent_id\n           where chain.deleted\n         )\n         select c.markdown\n         from chain\n         join contents c\n           on c.workspace_id = chain.workspace_id\n          and c.digest = chain.content_digest\n         where not chain.deleted\n         order by chain.depth\n         limit 1": {
    values: readonly [string | null, string | null];
    row: { markdown: string | null; };
  };
  "with sized as (\n     select q.ordinality, r.id as revision_id, r.file_id, r.path,\n            r.deleted, r.content_digest as digest, c.kind, c.markdown,\n            d.bytes as document, r.document_epoch as epoch, r.server_time,\n            sum(case when c.kind = 'markdown' then c.size else 0 end\n                + coalesce(octet_length(d.bytes), 0))\n              over (order by q.ordinality) as body_bytes\n       from (\n         select $1::uuid as workspace_id, wanted.id, wanted.ordinality\n           from unnest($2::uuid[]) with ordinality wanted(id, ordinality)\n         offset 0\n       ) q\n       left join lateral (\n         select r.id, r.workspace_id, r.file_id, r.path, r.deleted,\n                r.content_digest, r.document_epoch, r.server_time\n           from revisions r\n          where r.workspace_id = q.workspace_id and r.id = q.id\n          limit 1\n       ) r on true\n       left join lateral (\n         select c.kind, c.markdown, c.size from contents c\n          where c.workspace_id = r.workspace_id and c.digest = r.content_digest\n          limit 1\n       ) c on true\n       left join lateral (\n         select f.head_revision_id from files f\n          where f.workspace_id = r.workspace_id and f.id = r.file_id\n          limit 1\n       ) f on true\n       left join lateral (\n         select d.bytes from note_documents d\n          where d.workspace_id = r.workspace_id and d.file_id = r.file_id\n            and f.head_revision_id = r.id\n          limit 1\n       ) d on true\n   ), batch as (\n     select sized.*, count(*) over () as batch_count\n       from sized\n      where ordinality = 1 or body_bytes <= $3\n   )\n   select revision_id, file_id, path, deleted, digest, kind, markdown,\n          document, epoch, server_time, batch_count\n     from batch where kind is not null order by ordinality\n   /* not null: revision_id, file_id, path, deleted, digest, kind, server_time, batch_count */": {
    values: readonly [string | null, readonly (string | null)[] | null, string | number | bigint | null];
    row: { revision_id: string; file_id: string; path: string; deleted: boolean; digest: string; kind: "markdown" | "attachment"; markdown: string | null; document: Buffer | null; epoch: number | null; server_time: Date; batch_count: string; };
  };
};
