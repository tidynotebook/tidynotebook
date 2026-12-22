CREATE OR REPLACE FUNCTION public.notesapp_member_role(p_workspace_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT CASE WHEN m.role <> 'owner' AND NOT public.notesapp_workspace_live_collaboration(p_workspace_id)
    THEN 'viewer' ELSE m.role::text END
  FROM public.memberships m
  JOIN public.workspaces w ON w.id = m.workspace_id AND w.deleting_at IS NULL
  WHERE m.workspace_id = p_workspace_id AND m.account_id = public.notesapp_current_account()
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_member_role(uuid) TO notesapp_app;
