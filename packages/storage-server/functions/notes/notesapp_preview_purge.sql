CREATE OR REPLACE FUNCTION public.notesapp_preview_purge(p_workspace_id uuid, p_file_ids uuid[])
 RETURNS TABLE(file_ids uuid[], revision_ids uuid[], content_digests text[], attachment_object_ids uuid[], blocking_kind text[], blocking_target_id text[], blocking_referrer_id text[], blocking_description text[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
	v_file_ids uuid[];
	v_revision_ids uuid[];
	v_content_digests text[];
	v_attachment_object_ids uuid[];
	v_blocking_kind text[] := ARRAY[]::text[];
	v_blocking_target_id text[] := ARRAY[]::text[];
	v_blocking_referrer_id text[] := ARRAY[]::text[];
	v_blocking_description text[] := ARRAY[]::text[];
	v_ref RECORD;
BEGIN
	IF coalesce(public.notesapp_member_role(p_workspace_id), '') NOT IN ('owner', 'admin') THEN
		RAISE EXCEPTION 'notesapp: only an owner or admin can preview purge'
			USING ERRCODE = '42501';
	END IF;

	SELECT coalesce(array_agg(id), ARRAY[]::uuid[]) INTO v_file_ids
	FROM public.files
	WHERE workspace_id = p_workspace_id AND id = ANY(p_file_ids);

	SELECT coalesce(array_agg(id), ARRAY[]::uuid[]) INTO v_revision_ids
	FROM public.revisions
	WHERE workspace_id = p_workspace_id AND file_id = ANY(p_file_ids);

	SELECT coalesce(array_agg(DISTINCT content_digest), ARRAY[]::text[]) INTO v_content_digests
	FROM public.revisions
	WHERE workspace_id = p_workspace_id AND file_id = ANY(p_file_ids);

	SELECT coalesce(array_agg(DISTINCT c.object_id), ARRAY[]::uuid[]) INTO v_attachment_object_ids
	FROM public.contents c
	JOIN public.revisions r ON r.workspace_id = c.workspace_id AND r.content_digest = c.digest
	WHERE c.workspace_id = p_workspace_id
	  AND r.file_id = ANY(p_file_ids)
	  AND c.object_id IS NOT NULL;

	-- Check for external revisions referencing these attachment objects
	FOR v_ref IN
		SELECT DISTINCT c.object_id as target_id, r.id as referrer_id
		FROM public.contents c
		JOIN public.revisions r ON r.workspace_id = c.workspace_id AND r.content_digest = c.digest
		WHERE c.workspace_id = p_workspace_id
		  AND c.object_id = ANY(v_attachment_object_ids)
		  AND NOT (r.file_id = ANY(p_file_ids))
	LOOP
		v_blocking_kind := array_append(v_blocking_kind, 'revision');
		v_blocking_target_id := array_append(v_blocking_target_id, v_ref.target_id::text);
		v_blocking_referrer_id := array_append(v_blocking_referrer_id, v_ref.referrer_id::text);
		v_blocking_description := array_append(v_blocking_description, 'Attachment is referenced by a revision outside the purge set.');
	END LOOP;

	RETURN QUERY SELECT
		v_file_ids,
		v_revision_ids,
		v_content_digests,
		v_attachment_object_ids,
		v_blocking_kind,
		v_blocking_target_id,
		v_blocking_referrer_id,
		v_blocking_description;
END;
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_preview_purge(uuid, uuid[]) TO notesapp_app;
