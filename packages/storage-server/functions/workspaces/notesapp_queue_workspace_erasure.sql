-- Every access path to a workspace goes through a membership, a publication
-- token, or an invitation token. All three end here, in the transaction of
-- the request, before any row of the workspace is erased: the delete marker
-- ends the memberships, and the links and invitations go.
CREATE OR REPLACE FUNCTION public.notesapp_queue_workspace_erasure(p_workspace_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  UPDATE public.workspaces SET deleting_at = coalesce(deleting_at, clock_timestamp())
    WHERE id = p_workspace_id;
  UPDATE public.publications SET revoked_at = now()
    WHERE workspace_id = p_workspace_id AND revoked_at IS NULL;
  DELETE FROM public.workspace_invitations WHERE workspace_id = p_workspace_id;
  PERFORM public.notesapp_end_workspace_access(p_workspace_id);
  -- Open import uploads stop now, not when the erase removes the workspace row.
  INSERT INTO public.archive_multipart_scans (scope) VALUES (p_workspace_id::text)
    ON CONFLICT DO NOTHING;
  PERFORM public.notesapp_stop_workspace_imports(p_workspace_id, 16);
  INSERT INTO public.workspace_erasures (workspace_id) VALUES (p_workspace_id)
    ON CONFLICT (workspace_id) DO NOTHING;
END $function$;
