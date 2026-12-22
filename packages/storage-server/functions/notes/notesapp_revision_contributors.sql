CREATE OR REPLACE FUNCTION public.notesapp_revision_contributors(p_workspace uuid, p_revisions uuid[])
 RETURNS TABLE(revision_id uuid, account_id uuid, display_name text, former_member boolean, color_slot integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_is_member(p_workspace) THEN
    RAISE EXCEPTION 'Workspace access is required' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT r.id, m.account_id, nullif(u.name, ''), m.account_id IS NULL, m.color_slot
    FROM public.revisions r
    LEFT JOIN public.revision_contributors c ON c.workspace_id = r.workspace_id AND c.revision_id = r.id
    LEFT JOIN public.memberships m ON m.workspace_id = r.workspace_id AND m.account_id = coalesce(c.account_id, r.actor_account_id)
    LEFT JOIN public.account_identities ai ON ai.account_id = m.account_id
    LEFT JOIN public.auth_user u ON u.id = ai.auth_user_id
    WHERE r.workspace_id = p_workspace AND r.id = ANY(p_revisions)
    ORDER BY r.id, coalesce(c.account_id, r.actor_account_id);
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_revision_contributors(uuid, uuid[]) TO notesapp_app;
