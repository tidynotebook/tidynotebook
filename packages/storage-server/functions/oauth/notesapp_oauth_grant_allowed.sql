CREATE OR REPLACE FUNCTION public.notesapp_oauth_grant_allowed(p_client text, p_user text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT public.notesapp_oauth_issue_allowed(p_user) AND EXISTS (
    SELECT 1 FROM public.auth_oauth_consent WHERE client_id = p_client AND user_id = p_user);
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_oauth_grant_allowed(text, text) TO notesapp_auth;
