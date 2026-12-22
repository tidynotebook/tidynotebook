CREATE OR REPLACE FUNCTION public.notesapp_invalidate_oauth_account()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE u text;
BEGIN
  PERFORM public.notesapp_lock_account(NEW.id);
  IF NEW.state = 'disabled' OR NEW.removed_at IS NOT NULL THEN
    SELECT auth_user_id INTO u FROM public.account_identities WHERE account_id = NEW.id;
    IF u IS NOT NULL THEN PERFORM public.notesapp_oauth_revoke_user(u); END IF;
  END IF;
  RETURN NEW;
END $function$;
