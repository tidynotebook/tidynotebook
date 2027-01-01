CREATE OR REPLACE FUNCTION public.notesapp_add_api_key(p_id uuid, p_name text, p_digest text, p_days integer, p_read_only boolean)
 RETURNS TABLE(key_id uuid, name text, created_at timestamp with time zone, expires_at timestamp with time zone, last_used_at timestamp with time zone, read_only boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE account uuid := public.notesapp_current_account();
BEGIN
  -- The account lock orders creation, disable, removal and the bound.
  PERFORM 1 FROM public.accounts a WHERE a.id = account AND a.state = 'enabled'
    AND a.removed_at IS NULL AND public.notesapp_effective_standing(a) = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'notesapp: key creation is refused' USING ERRCODE = '42501'; END IF;
  IF p_days IS NULL OR p_days < 1 OR p_days > 365 OR p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$'
    OR p_name IS NULL OR char_length(p_name) NOT BETWEEN 1 AND 80 OR p_name <> btrim(p_name)
    OR p_name ~ '[[:cntrl:]]' OR p_read_only IS NULL THEN
    RAISE EXCEPTION 'notesapp: key input is refused' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.api_keys k WHERE k.account_id = account) >= 25 THEN RETURN; END IF;
  RETURN QUERY INSERT INTO public.api_keys AS k (id, account_id, name, token_digest, expires_at, read_only)
    VALUES (p_id, account, p_name, p_digest, now() + p_days * interval '1 day', p_read_only)
    RETURNING k.id, k.name, k.created_at, k.expires_at, k.last_used_at, k.read_only;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_add_api_key(uuid, text, text, integer, boolean) TO notesapp_app;
