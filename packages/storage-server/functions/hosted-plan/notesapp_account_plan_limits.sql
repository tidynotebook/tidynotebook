CREATE OR REPLACE FUNCTION public.notesapp_account_plan_limits(p_account uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT a.plan_limits FROM public.accounts a WHERE a.id = p_account
    AND (p_account = public.notesapp_current_account()
      OR public.notesapp_is_administrator() OR public.notesapp_is_operator())
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_account_plan_limits(uuid) TO notesapp_app;
