CREATE OR REPLACE FUNCTION public.notesapp_account_connected_apps()
 RETURNS TABLE(grant_id text, client_id text, client_name text, scopes text[], last_used_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT c.id, c.client_id, cl.name,
    ARRAY(SELECT DISTINCT scope FROM unnest(c.scopes) AS scope WHERE scope IN ('notes:read','notes:write','tasks:read','tasks:write') ORDER BY scope),
    c.last_used_at
  FROM public.auth_oauth_consent c
  JOIN public.auth_oauth_client cl ON cl.client_id = c.client_id
  JOIN public.account_identities ai ON ai.auth_user_id = c.user_id
  JOIN public.accounts a ON a.id = ai.account_id
  WHERE a.id = public.notesapp_current_account() AND a.state = 'enabled' AND a.removed_at IS NULL
  ORDER BY c.created_at DESC, c.id;
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_account_connected_apps() TO notesapp_app;
