CREATE OR REPLACE FUNCTION public.notesapp_current_member_color(p_workspace uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT color_slot FROM public.memberships
  WHERE workspace_id = p_workspace AND account_id = public.notesapp_current_account()
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_current_member_color(uuid) TO notesapp_app;
