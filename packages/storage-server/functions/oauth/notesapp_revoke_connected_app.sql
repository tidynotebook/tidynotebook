CREATE OR REPLACE FUNCTION public.notesapp_revoke_connected_app(p_grant text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE account uuid := public.notesapp_current_account(); u text; c text;
BEGIN
  IF account IS NULL THEN RETURN false; END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  PERFORM set_config('statement_timeout', '5000ms', true);
  PERFORM public.notesapp_lock_account(account);
  SELECT ai.auth_user_id INTO u FROM public.account_identities ai JOIN public.accounts a ON a.id = ai.account_id
    WHERE a.id = account AND a.state = 'enabled' AND a.removed_at IS NULL;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT client_id INTO c FROM public.auth_oauth_consent WHERE id = p_grant AND user_id = u;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM public.notesapp_oauth_lock_pair(c, u);
  DELETE FROM public.auth_oauth_consent WHERE id = p_grant AND user_id = u;
  RETURN FOUND;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_revoke_connected_app(text) TO notesapp_app;
