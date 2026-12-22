CREATE OR REPLACE FUNCTION public.notesapp_oauth_lock_pair(p_client text, p_user text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE account uuid := public.notesapp_oauth_account(p_user);
BEGIN
  IF account IS NULL THEN RETURN false; END IF;
  PERFORM public.notesapp_lock_account(account);
  PERFORM pg_advisory_xact_lock(hashtext('notesapp:oauth-pair'), hashtext(p_client || ':' || account::text));
  RETURN true;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_oauth_lock_pair(text, text) TO notesapp_auth;
