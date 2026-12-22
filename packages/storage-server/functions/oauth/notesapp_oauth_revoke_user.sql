CREATE OR REPLACE FUNCTION public.notesapp_oauth_revoke_user(p_user text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE c record; account uuid := public.notesapp_oauth_account(p_user);
BEGIN
  IF account IS NULL THEN RETURN; END IF;
  PERFORM public.notesapp_lock_account(account);
  FOR c IN SELECT DISTINCT client_id FROM (
    SELECT client_id FROM public.auth_oauth_access_token WHERE user_id = p_user
    UNION SELECT client_id FROM public.auth_oauth_refresh_token WHERE user_id = p_user
    UNION SELECT client_id FROM public.auth_oauth_consent WHERE user_id = p_user
    UNION SELECT (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->'query'->>'client_id' AS client_id FROM public.auth_verification
      WHERE value LIKE '{%' AND (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->>'type' = 'authorization_code' AND (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->>'userId' = p_user
  ) pairs ORDER BY client_id LOOP
    PERFORM public.notesapp_oauth_lock_pair(c.client_id, p_user);
  END LOOP;
  DELETE FROM public.auth_oauth_access_token WHERE user_id = p_user;
  DELETE FROM public.auth_oauth_refresh_token WHERE user_id = p_user;
  DELETE FROM public.auth_oauth_consent WHERE user_id = p_user;
  DELETE FROM public.auth_verification WHERE value LIKE '{%' AND (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->>'type' = 'authorization_code'
    AND (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->>'userId' = p_user;
END $function$;
