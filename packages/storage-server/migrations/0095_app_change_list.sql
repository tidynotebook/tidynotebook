ALTER TABLE "revisions" ADD COLUMN "link_update" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_app_changes(p_grant text, p_micros bigint, p_changeset uuid, p_revision uuid, p_limit integer)
 RETURNS TABLE(micros bigint, at timestamp with time zone, workspace_id uuid, changeset_id uuid, revision_id uuid, file_id uuid, kind text, path text, deleted boolean, before_revision_id uuid, before_path text, before_deleted boolean, before_same_app boolean, link_update boolean, head_revision_id uuid, head_path text, head_deleted boolean, head_restored_from uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT (extract(epoch FROM a.at) * 1000000)::bigint, a.at, r.workspace_id, r.changeset_id, r.id, r.file_id,
    f.kind::text, r.path, r.deleted, b.id, b.path, b.deleted,
    -- A value and not EXISTS, because PostgreSQL can answer EXISTS with a read of all the changes of the app.
    (SELECT s.source_id FROM public.app_changes s
      WHERE s.workspace_id = r.workspace_id AND s.changeset_id = b.changeset_id) IS NOT DISTINCT FROM a.source_id,
    r.link_update,
    f.head_revision_id, f.path, f.deleted,
    -- The app can restore a version too. That is a change of the app, and not an undo of its work.
    -- A caller can name a version next to another text, so only the same text of the same file counts.
    CASE WHEN (SELECT s.source_id FROM public.app_changes s
      WHERE s.workspace_id = h.workspace_id AND s.changeset_id = h.changeset_id) IS DISTINCT FROM a.source_id
    THEN (SELECT v.id FROM public.revisions v WHERE v.workspace_id = h.workspace_id AND v.id = h.restored_from
      AND v.file_id = h.file_id AND v.content_digest = h.content_digest) END
  FROM (
    -- The page comes from the index first. One more change than the page fills
    -- the place of the change that the cursor names. The conditions are not
    -- joins, because a join reads all the changes of the app.
    SELECT c.at, c.workspace_id, c.changeset_id, c.source_id FROM public.app_changes c
    WHERE c.source_id = (
        SELECT s.id FROM public.app_sources s
        JOIN public.auth_oauth_consent g ON g.id = s.grant_id
        JOIN public.account_identities ai ON ai.auth_user_id = g.user_id
        WHERE s.grant_id = p_grant AND ai.account_id = public.notesapp_current_account())
      AND (c.at, c.changeset_id) <= (
        coalesce('epoch'::timestamptz + p_micros * interval '1 microsecond', 'infinity'),
        coalesce(p_changeset, 'ffffffff-ffff-ffff-ffff-ffffffffffff'))
      AND c.workspace_id = ANY (ARRAY(
        SELECT m.workspace_id FROM public.memberships m
        JOIN public.workspaces w ON w.id = m.workspace_id AND w.deleting_at IS NULL
        WHERE m.account_id = public.notesapp_current_account()))
      AND (SELECT true FROM public.revisions v WHERE v.workspace_id = c.workspace_id AND v.changeset_id = c.changeset_id LIMIT 1)
    ORDER BY c.at DESC, c.changeset_id DESC
    LIMIT p_limit + 1
  ) a
  JOIN public.revisions r ON r.workspace_id = a.workspace_id AND r.changeset_id = a.changeset_id
  JOIN public.files f ON f.workspace_id = r.workspace_id AND f.id = r.file_id
  LEFT JOIN public.revisions h ON h.workspace_id = f.workspace_id AND h.id = f.head_revision_id
  LEFT JOIN LATERAL (
    SELECT p.id, p.path, p.deleted, p.changeset_id FROM public.revision_parents e
    JOIN public.revisions p ON p.workspace_id = e.workspace_id AND p.id = e.parent_id
    WHERE e.workspace_id = r.workspace_id AND e.child_id = r.id
    ORDER BY e.ordinal LIMIT 1
  ) b ON true
  WHERE p_micros IS NULL
    OR (a.at, a.changeset_id, r.id) < ('epoch'::timestamptz + p_micros * interval '1 microsecond', p_changeset, p_revision)
  ORDER BY a.at DESC, a.changeset_id DESC, r.id DESC
  LIMIT p_limit;
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_app_changes(text, bigint, uuid, uuid, integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_app_changes(text, bigint, uuid, uuid, integer) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 96; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
