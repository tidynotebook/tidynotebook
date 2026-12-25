CREATE OR REPLACE FUNCTION public.notesapp_api_key_access(p_digest text)
 RETURNS TABLE(account_id uuid, auth_user_id text, standing public.account_standing, email text, name text, read_only boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  RETURN QUERY WITH used AS (
    UPDATE public.api_keys k SET last_used_at = now()
    FROM public.accounts a
    WHERE k.token_digest = p_digest AND k.expires_at > now()
      AND a.id = k.account_id AND a.state = 'enabled' AND a.removed_at IS NULL
    RETURNING k.account_id, k.read_only
  ) SELECT a.id, ai.auth_user_id, public.notesapp_effective_standing(a), u.email, u.name, k.read_only
    FROM used k JOIN public.accounts a ON a.id = k.account_id
    JOIN public.account_identities ai ON ai.account_id = a.id
    JOIN public.auth_user u ON u.id = ai.auth_user_id;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_api_key_access(text) TO notesapp_app;
