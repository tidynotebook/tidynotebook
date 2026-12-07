ALTER TABLE "account_preferences" ADD COLUMN "usage_analytics" boolean DEFAULT true NOT NULL;--> statement-breakpoint

-- Whether an account allows product analytics events. The default matches
-- defaultUsageAnalytics in packages/core. The installation sends no event
-- unless its operator turns analytics on, so the default changes nothing on
-- an installation that keeps it off.
--
-- The analytics recorder checks an account outside its request transaction,
-- where the row policy shows no row. This function answers one boolean for
-- one account and nothing else. A removed or unknown account allows nothing.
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
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 74; $$;
