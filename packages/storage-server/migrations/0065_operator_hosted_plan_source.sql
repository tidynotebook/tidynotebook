CREATE FUNCTION public.notesapp_operator_hosted_plan_source_revision(p_account uuid)
RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT (a.hosted_plan->>'sourceRevision')::bigint
    FROM public.accounts a
    WHERE a.id = p_account AND a.removed_at IS NULL
      AND a.hosted_plan->>'controlsRevision' = a.controls_revision::text
      AND public.notesapp_is_operator()
$$;
REVOKE ALL ON FUNCTION public.notesapp_operator_hosted_plan_source_revision(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_operator_hosted_plan_source_revision(uuid) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 66; $$;
