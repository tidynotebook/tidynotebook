CREATE OR REPLACE FUNCTION public.notesapp_owner_workspace_memberships(p_owner uuid, p_member uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT count(*)::integer FROM public.memberships owned
    JOIN public.memberships m ON m.workspace_id = owned.workspace_id
    JOIN public.workspaces w ON w.id = owned.workspace_id AND w.deleting_at IS NULL
  WHERE owned.account_id = p_owner AND owned.role = 'owner'
    AND m.account_id = p_member AND m.role <> 'owner'
$function$;
