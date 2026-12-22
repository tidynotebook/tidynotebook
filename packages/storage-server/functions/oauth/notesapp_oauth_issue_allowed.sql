CREATE OR REPLACE FUNCTION public.notesapp_oauth_issue_allowed(p_user text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT EXISTS (SELECT 1 FROM public.accounts a JOIN public.account_identities ai ON ai.account_id = a.id
   WHERE ai.auth_user_id = p_user AND a.state = 'enabled' AND a.removed_at IS NULL);
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_oauth_issue_allowed(text) TO notesapp_auth;
