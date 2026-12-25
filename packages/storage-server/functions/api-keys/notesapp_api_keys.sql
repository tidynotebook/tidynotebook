CREATE OR REPLACE FUNCTION public.notesapp_api_keys()
 RETURNS TABLE(key_id uuid, name text, created_at timestamp with time zone, expires_at timestamp with time zone, last_used_at timestamp with time zone, read_only boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT k.id, k.name, k.created_at, k.expires_at, k.last_used_at, k.read_only
  FROM public.api_keys k WHERE k.account_id = public.notesapp_current_account()
  ORDER BY k.created_at DESC, k.id;
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_api_keys() TO notesapp_app;
