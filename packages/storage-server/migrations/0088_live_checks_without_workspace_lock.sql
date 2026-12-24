-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_bind_note_client(p_workspace uuid, p_file uuid, p_epoch integer, p_client bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  caller uuid := public.notesapp_current_account();
  caller_role text;
  binding public.note_client_bindings%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.files
    WHERE workspace_id = p_workspace AND id = p_file FOR KEY SHARE;
  caller_role := public.notesapp_member_role(p_workspace);
  IF caller_role IS NULL OR NOT public.notesapp_workspace_live_collaboration(p_workspace) OR NOT EXISTS (
    SELECT 1 FROM public.note_documents d JOIN public.files f
    ON f.workspace_id = d.workspace_id AND f.id = d.file_id
    WHERE d.workspace_id = p_workspace AND d.file_id = p_file AND d.epoch = p_epoch AND NOT f.deleted
  ) THEN RETURN false; END IF;
  INSERT INTO public.note_client_bindings (workspace_id, file_id, epoch, client_id, account_id, can_write)
    VALUES (p_workspace, p_file, p_epoch, p_client, caller, caller_role <> 'viewer' AND public.notesapp_workspace_writable(p_workspace))
    ON CONFLICT (workspace_id, file_id, epoch, client_id) DO UPDATE
    SET can_write = true
    WHERE public.note_client_bindings.account_id = caller
      AND NOT public.note_client_bindings.can_write AND excluded.can_write;
  SELECT * INTO binding FROM public.note_client_bindings
    WHERE workspace_id = p_workspace AND file_id = p_file AND epoch = p_epoch AND client_id = p_client;
  RETURN binding.account_id = caller;
END $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_bind_note_client(uuid, uuid, integer, bigint) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_bind_note_client(uuid, uuid, integer, bigint) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_purge_files(p_workspace_id uuid, p_file_ids uuid[])
 RETURNS TABLE(purged_file_ids uuid[], purged_revision_ids uuid[], reclaimed_bytes bigint, unreferenced_object_ids uuid[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
	v_blocking_count integer;
	v_purged_file_ids uuid[];
	v_purged_revision_ids uuid[];
	v_attachment_object_ids uuid[];
	v_content_digests text[];
	v_reclaimed_content_bytes bigint := 0;
	v_reclaimed_attachment_bytes bigint := 0;
	v_reclaimed_overhead_bytes bigint := 0;
	v_total_reclaimed bigint := 0;
	v_unreferenced_objects uuid[];
BEGIN
	IF coalesce(public.notesapp_member_role(p_workspace_id), '') NOT IN ('owner', 'admin') THEN
		RAISE EXCEPTION 'notesapp: only an owner or admin can purge files'
			USING ERRCODE = '42501';
	END IF;
	-- A locked owner purges nothing (record 0201).
	PERFORM public.notesapp_require_writable(p_workspace_id);

	SELECT coalesce(array_agg(id), ARRAY[]::uuid[]) INTO v_purged_file_ids
	FROM public.files
	WHERE workspace_id = p_workspace_id AND id = ANY(p_file_ids);

	SELECT coalesce(array_agg(id), ARRAY[]::uuid[]),
		coalesce(array_agg(DISTINCT content_digest), ARRAY[]::text[])
	INTO v_purged_revision_ids, v_content_digests
	FROM public.revisions
	WHERE workspace_id = p_workspace_id AND file_id = ANY(p_file_ids);

	SELECT coalesce(array_agg(DISTINCT c.object_id), ARRAY[]::uuid[]) INTO v_attachment_object_ids
	FROM public.contents c
	WHERE c.workspace_id = p_workspace_id
	  AND c.digest = ANY(v_content_digests)
	  AND c.object_id IS NOT NULL;

	-- A revision outside the purge set that uses one of these objects blocks the purge.
	IF array_length(v_attachment_object_ids, 1) > 0 THEN
		SELECT count(*) INTO v_blocking_count
		FROM public.contents c
		JOIN public.revisions r ON r.workspace_id = c.workspace_id AND r.content_digest = c.digest
		WHERE c.workspace_id = p_workspace_id
		  AND c.object_id = ANY(v_attachment_object_ids)
		  AND NOT (r.file_id = ANY(p_file_ids));

		IF v_blocking_count > 0 THEN
			RAISE EXCEPTION 'notesapp: attachment is referenced outside the purge set'
				USING ERRCODE = '23503';
		END IF;
	END IF;

	PERFORM set_config('notesapp.purge', 'on', true);

	DELETE FROM public.search_index
	WHERE workspace_id = p_workspace_id AND file_id = ANY(p_file_ids);

	-- A live snapshot may pin a revision that this purge removes. Its items go
	-- first, so the foreign key to `revisions` holds.
	DELETE FROM public.snapshot_items
	WHERE workspace_id = p_workspace_id
	  AND revision_id = ANY(v_purged_revision_ids);

	DELETE FROM public.live_paths
	WHERE workspace_id = p_workspace_id AND file_id = ANY(p_file_ids);

	UPDATE public.files
	SET head_revision_id = NULL
	WHERE workspace_id = p_workspace_id AND id = ANY(p_file_ids);

	DELETE FROM public.revision_parents
	WHERE workspace_id = p_workspace_id
	  AND (child_id = ANY(v_purged_revision_ids) OR parent_id = ANY(v_purged_revision_ids));

	DELETE FROM public.revisions
	WHERE workspace_id = p_workspace_id AND file_id = ANY(p_file_ids);

	-- The document of a note is workspace data of that note, so a permanent
	-- deletion removes it with the note itself (records 0081, 0083).
	DELETE FROM public.note_documents
	WHERE workspace_id = p_workspace_id AND file_id = ANY(p_file_ids);

	DELETE FROM public.files
	WHERE workspace_id = p_workspace_id AND id = ANY(p_file_ids);

	-- After the files: a client that binds now holds a lock on its file, so the
	-- statement before this one waits for it and this one sees its row.
	DELETE FROM public.note_client_bindings
	WHERE workspace_id = p_workspace_id AND file_id = ANY(p_file_ids);

	INSERT INTO public.purge_markers (workspace_id, file_id, purged_at)
	SELECT p_workspace_id, unnest(p_file_ids), clock_timestamp()
	ON CONFLICT (workspace_id, file_id) DO NOTHING;

	-- Only the contents of the purged revisions can lose their last
	-- reference here. The reclaim job collects other orphan objects.
	SELECT coalesce(sum(size), 0),
		coalesce(sum(size) FILTER (WHERE c.kind = 'attachment'), 0)
	INTO v_reclaimed_content_bytes, v_reclaimed_attachment_bytes
	FROM public.contents c
	WHERE c.workspace_id = p_workspace_id
	  AND c.digest = ANY(v_content_digests)
	  AND NOT EXISTS (
		SELECT 1 FROM public.revisions r
		WHERE r.workspace_id = p_workspace_id AND r.content_digest = c.digest
	  );

	DELETE FROM public.contents c
	WHERE c.workspace_id = p_workspace_id
	  AND c.digest = ANY(v_content_digests)
	  AND NOT EXISTS (
		SELECT 1 FROM public.revisions r
		WHERE r.workspace_id = p_workspace_id AND r.content_digest = c.digest
	  );

	-- The objects are marked after their contents go, so an object of a
	-- purged note is marked in this transaction. An object finalized in the
	-- last 24 hours can belong to an upload whose commit has not come yet.
	SELECT coalesce(array_agg(ao.id), ARRAY[]::uuid[]) INTO v_unreferenced_objects
	FROM public.attachment_objects ao
	WHERE ao.workspace_id = p_workspace_id
	  AND ao.id = ANY(v_attachment_object_ids)
	  AND ao.state = 'finalized'
	  AND ao.finalized_at < clock_timestamp() - interval '24 hours'
	  AND NOT EXISTS (
		SELECT 1 FROM public.contents c
		WHERE c.workspace_id = p_workspace_id AND c.object_id = ao.id
	  );

	UPDATE public.attachment_objects
	SET state = 'unavailable'
	WHERE workspace_id = p_workspace_id AND id = ANY(v_unreferenced_objects);

	v_reclaimed_overhead_bytes := coalesce(array_length(v_purged_revision_ids, 1), 0)::bigint * 1024;
	v_total_reclaimed := v_reclaimed_content_bytes + v_reclaimed_overhead_bytes;

	IF v_total_reclaimed > 0 THEN
		UPDATE public.workspace_usage
		SET bytes_used = greatest(0, bytes_used - v_total_reclaimed),
			text_bytes = greatest(0, least(
				text_bytes - (v_total_reclaimed - v_reclaimed_attachment_bytes),
				bytes_used - v_total_reclaimed))
		WHERE workspace_id = p_workspace_id;
	END IF;

	PERFORM set_config('notesapp.purge', 'off', true);

	RETURN QUERY SELECT
		v_purged_file_ids,
		v_purged_revision_ids,
		v_total_reclaimed,
		v_unreferenced_objects;
END;
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_purge_files(uuid, uuid[]) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_purge_files(uuid, uuid[]) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 89; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
