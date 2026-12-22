CREATE OR REPLACE FUNCTION public.notesapp_scheduled_access_enabled()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT scheduled_account_removal FROM public.installation_settings
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_scheduled_access_enabled() TO notesapp_app, notesapp_auth;
