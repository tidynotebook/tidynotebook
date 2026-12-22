-- One new consent consumes one slot. The account lock serializes all pairs.
CREATE OR REPLACE FUNCTION public.notesapp_bound_oauth_grants()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  PERFORM public.notesapp_oauth_lock_pair(NEW.client_id, NEW.user_id);
  IF NOT EXISTS (SELECT 1 FROM public.auth_oauth_consent WHERE client_id = NEW.client_id AND user_id = NEW.user_id)
    AND (SELECT count(*) FROM public.auth_oauth_consent WHERE user_id = NEW.user_id) >= 25 THEN
    RAISE EXCEPTION 'oauth_grant_limit' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $function$;
