CREATE OR REPLACE FUNCTION public.notesapp_revoke_api_key(p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  DELETE FROM public.api_keys WHERE id = p_id AND account_id = public.notesapp_current_account();
  RETURN FOUND;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_revoke_api_key(uuid) TO notesapp_app;
