CREATE FUNCTION public.notesapp_allows_quota_cleanup(p_workspace uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT public.notesapp_is_member(p_workspace) AND EXISTS (
    SELECT FROM public.accounts a WHERE a.id = public.notesapp_workspace_owner(p_workspace)
      AND a.plan_limits IS NOT NULL
  )
$$;
REVOKE ALL ON FUNCTION public.notesapp_allows_quota_cleanup(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_allows_quota_cleanup(uuid) TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_add_usage(
  p_workspace uuid, p_text_delta bigint, p_attachment_delta bigint, p_cleanup boolean
)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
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
END $$;
REVOKE ALL ON FUNCTION public.notesapp_add_usage(uuid, bigint, bigint, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_add_usage(uuid, bigint, bigint, boolean) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 61; $$;
