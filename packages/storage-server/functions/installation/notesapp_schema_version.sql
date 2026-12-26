CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 106; $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
