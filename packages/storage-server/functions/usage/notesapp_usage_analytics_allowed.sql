-- Whether an account allows product analytics events. The default matches
-- defaultUsageAnalytics in packages/core. The installation sends no event
-- unless its operator turns analytics on, so the default changes nothing on
-- an installation that keeps it off.
--
-- The analytics recorder checks the accounts of a batch outside any request
-- transaction, where the row policy shows no row, before each send attempt.
-- These functions answer which accounts allow analytics now and nothing
-- else. A removed or unknown account allows nothing. An account without a
-- settings row has had no opt-in, and its account id names its period.
CREATE OR REPLACE FUNCTION public.notesapp_usage_analytics_allowed(target uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.accounts a
      LEFT JOIN public.account_preferences p ON p.account_id = a.id
      WHERE a.id = target AND a.removed_at IS NULL
        AND coalesce(p.usage_analytics, true)
  )
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_usage_analytics_allowed(uuid) TO notesapp_app;
