CREATE OR REPLACE FUNCTION public.notesapp_allows_quota_cleanup(p_workspace uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT public.notesapp_is_member(p_workspace) AND EXISTS (
    SELECT FROM public.accounts a WHERE a.id = public.notesapp_workspace_owner(p_workspace)
      AND a.plan_limits IS NOT NULL
  )
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_allows_quota_cleanup(uuid) TO notesapp_app;
