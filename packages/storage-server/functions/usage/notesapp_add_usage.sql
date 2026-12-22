CREATE OR REPLACE FUNCTION public.notesapp_add_usage(p_workspace_id uuid, p_text_delta bigint, p_attachment_delta bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		updated bigint;
		owned record;
	BEGIN
		IF NOT public.notesapp_is_member(p_workspace_id) THEN
			RAISE EXCEPTION 'notesapp: the account is not a member of this workspace'
				USING ERRCODE = '42501';
		END IF;
		IF p_text_delta < 0 OR p_attachment_delta < 0 THEN
			RAISE EXCEPTION 'notesapp: workspace usage cannot be reduced through this path'
				USING ERRCODE = '23514';
		END IF;
		SELECT * INTO owned FROM public.notesapp_account_usage(p_workspace_id);
		IF owned.standing IS DISTINCT FROM 'active' THEN
			RAISE EXCEPTION 'notesapp: the owner account is locked'
				USING ERRCODE = 'NA004';
		END IF;
		IF owned.used_bytes + p_text_delta + p_attachment_delta > owned.limit_bytes
			OR (owned.text_limit_bytes IS NOT NULL
				AND owned.text_bytes + p_text_delta > owned.text_limit_bytes) THEN
			RAISE EXCEPTION 'notesapp: the owner account has no room left'
				USING ERRCODE = 'NA003';
		END IF;
		UPDATE public.workspace_usage
		SET bytes_used = bytes_used + p_text_delta + p_attachment_delta,
			text_bytes = text_bytes + p_text_delta
		WHERE workspace_id = p_workspace_id
		RETURNING bytes_used INTO updated;
		IF updated IS NULL THEN
			RAISE EXCEPTION 'notesapp: the workspace has no usage record'
				USING ERRCODE = '23503';
		END IF;
		RETURN updated;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_add_usage(uuid, bigint, bigint) TO notesapp_app;
CREATE OR REPLACE FUNCTION public.notesapp_add_usage(p_workspace uuid, p_text_delta bigint, p_attachment_delta bigint, p_cleanup boolean)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE updated bigint;
BEGIN
  IF p_cleanup IS DISTINCT FROM true THEN
    RETURN public.notesapp_add_usage(p_workspace, p_text_delta, p_attachment_delta);
  END IF;
  IF NOT public.notesapp_allows_quota_cleanup(p_workspace)
    OR p_text_delta NOT BETWEEN 0 AND 1048576 OR p_attachment_delta IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'notesapp: invalid quota cleanup' USING ERRCODE = '42501';
  END IF;
  PERFORM public.notesapp_require_writable(p_workspace);
  UPDATE public.workspace_usage
  SET bytes_used = bytes_used + p_text_delta, text_bytes = text_bytes + p_text_delta
  WHERE workspace_id = p_workspace
  RETURNING bytes_used INTO updated;
  IF updated IS NULL THEN
    RAISE EXCEPTION 'notesapp: the workspace has no usage record' USING ERRCODE = '23503';
  END IF;
  RETURN updated;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_add_usage(uuid, bigint, bigint, boolean) TO notesapp_app;
