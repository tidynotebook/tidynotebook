CREATE OR REPLACE FUNCTION public.notesapp_oauth_account(p_user text)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT account_id FROM public.account_identities WHERE auth_user_id = p_user;
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_oauth_account(text) TO notesapp_auth;
