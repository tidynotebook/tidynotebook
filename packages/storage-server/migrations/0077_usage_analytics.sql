ALTER TABLE "account_preferences" ADD COLUMN "usage_analytics" boolean DEFAULT true NOT NULL;--> statement-breakpoint

-- Whether an account allows product analytics events. The default matches
-- defaultUsageAnalytics in packages/core. The installation sends no event
-- unless its operator turns analytics on, so the default changes nothing on
-- an installation that keeps it off.
--
-- The analytics recorder checks the accounts of a batch outside any request
-- transaction, where the row policy shows no row, before each send attempt.
-- These functions answer which accounts allow analytics now and nothing
-- else. A removed or unknown account allows nothing.
CREATE FUNCTION public.notesapp_usage_analytics_allowed(target uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.accounts a
      LEFT JOIN public.account_preferences p ON p.account_id = a.id
      WHERE a.id = target AND a.removed_at IS NULL
        AND coalesce(p.usage_analytics, true)
  )
$$;
REVOKE ALL ON FUNCTION public.notesapp_usage_analytics_allowed(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_usage_analytics_allowed(uuid) TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_usage_analytics_allowed_accounts(targets uuid[])
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT a.id FROM public.accounts a
    LEFT JOIN public.account_preferences p ON p.account_id = a.id
    WHERE a.id = ANY (targets) AND a.removed_at IS NULL
      AND coalesce(p.usage_analytics, true)
$$;
REVOKE ALL ON FUNCTION public.notesapp_usage_analytics_allowed_accounts(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_usage_analytics_allowed_accounts(uuid[]) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 78; $$;
