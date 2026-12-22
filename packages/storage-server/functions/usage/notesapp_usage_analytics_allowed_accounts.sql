CREATE OR REPLACE FUNCTION public.notesapp_usage_analytics_allowed_accounts(targets uuid[])
 RETURNS TABLE(id uuid, since timestamp with time zone, period uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT a.id, p.usage_analytics_since, coalesce(p.usage_analytics_period, a.id)
    FROM public.accounts a
    LEFT JOIN public.account_preferences p ON p.account_id = a.id
    WHERE a.id = ANY (targets) AND a.removed_at IS NULL
      AND coalesce(p.usage_analytics, true)
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_usage_analytics_allowed_accounts(uuid[]) TO notesapp_app;
