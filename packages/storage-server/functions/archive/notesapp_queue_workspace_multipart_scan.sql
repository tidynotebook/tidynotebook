CREATE OR REPLACE FUNCTION public.notesapp_queue_workspace_multipart_scan()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  INSERT INTO public.archive_multipart_scans (scope) VALUES (OLD.id::text) ON CONFLICT DO NOTHING;
  RETURN OLD;
END
$function$;
