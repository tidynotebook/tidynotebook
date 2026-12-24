-- Only the account that made a change learns that an app made it.
CREATE OR REPLACE FUNCTION public.notesapp_revision_apps(p_workspace uuid, p_revisions uuid[])
 RETURNS TABLE(revision_id uuid, app_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_is_member(p_workspace) THEN
    RAISE EXCEPTION 'Workspace access is required' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT r.id, own.name
    FROM public.revisions r
    JOIN public.changesets ch ON ch.workspace_id = r.workspace_id AND ch.id = r.changeset_id
      AND ch.actor_account_id = public.notesapp_current_account()
    JOIN public.app_changes a ON a.workspace_id = ch.workspace_id AND a.changeset_id = ch.id
    LEFT JOIN LATERAL (
      SELECT nullif(left(btrim(cl.name), 256), '') AS name
      FROM public.app_sources s
      JOIN public.auth_oauth_consent c ON c.id = s.grant_id
      JOIN public.auth_oauth_client cl ON cl.client_id = c.client_id
      JOIN public.account_identities ai ON ai.auth_user_id = c.user_id
      WHERE s.id = a.source_id AND ai.account_id = ch.actor_account_id
    ) own ON true
    WHERE r.workspace_id = p_workspace AND r.id = ANY(p_revisions);
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_revision_apps(uuid, uuid[]) TO notesapp_app;
