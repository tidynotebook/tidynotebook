CREATE OR REPLACE FUNCTION public.notesapp_invalidate_password_keys()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  PERFORM public.notesapp_lock_account(public.notesapp_oauth_account(NEW.user_id));
  PERFORM public.notesapp_oauth_revoke_user(NEW.user_id);
  PERFORM 1 FROM public.accounts a JOIN public.account_identities ai ON ai.account_id = a.id
    WHERE ai.auth_user_id = NEW.user_id ORDER BY a.id FOR UPDATE OF a;
  DELETE FROM public.api_keys k USING public.account_identities ai
    WHERE ai.account_id = k.account_id AND ai.auth_user_id = NEW.user_id;
  RETURN NEW;
END $function$;
