CREATE OR REPLACE FUNCTION public.notesapp_workspace_live_collaboration(p_workspace uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT a.plan_limits IS NULL OR a.collaboration
    FROM public.accounts a
    WHERE a.id = public.notesapp_workspace_owner(p_workspace)
      AND public.notesapp_is_member(p_workspace)
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_workspace_live_collaboration(uuid) TO notesapp_app;
