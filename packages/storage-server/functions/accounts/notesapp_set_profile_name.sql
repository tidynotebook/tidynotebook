CREATE OR REPLACE FUNCTION public.notesapp_set_profile_name(p_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF p_name IS NULL OR char_length(p_name) NOT BETWEEN 1 AND 256 OR p_name <> btrim(p_name) THEN
    RAISE EXCEPTION 'notesapp: profile input is refused' USING ERRCODE = '22023';
  END IF;
  UPDATE public.auth_user u SET name = p_name, updated_at = now()
    FROM public.account_identities ai JOIN public.accounts a ON a.id = ai.account_id
    WHERE u.id = ai.auth_user_id AND a.id = public.notesapp_current_account()
      AND a.state = 'enabled' AND a.removed_at IS NULL AND public.notesapp_effective_standing(a) = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'notesapp: profile change is refused' USING ERRCODE = '42501'; END IF;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_set_profile_name(text) TO notesapp_app;
