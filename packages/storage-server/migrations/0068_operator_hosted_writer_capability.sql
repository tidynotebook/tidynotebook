CREATE FUNCTION public.notesapp_operator_hosted_plan_writer()
RETURNS TABLE (active boolean, writer_epoch bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT hosted_plan_writer_active, nullif(hosted_plan_writer_epoch, 0)
    FROM public.installation_settings
    WHERE id AND public.notesapp_is_operator() IS TRUE
$$;
REVOKE ALL ON FUNCTION public.notesapp_operator_hosted_plan_writer() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_operator_hosted_plan_writer() TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 69; $$;
