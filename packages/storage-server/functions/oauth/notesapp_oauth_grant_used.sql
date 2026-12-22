CREATE OR REPLACE FUNCTION public.notesapp_oauth_grant_used()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_oauth_pair_held(NEW.client_id, NEW.user_id) THEN
    RAISE EXCEPTION 'notesapp: token issue needs its pair lock' USING ERRCODE = '42501';
  END IF;
  UPDATE public.auth_oauth_consent SET last_used_at = clock_timestamp()
    WHERE client_id = NEW.client_id AND user_id = NEW.user_id;
  RETURN NEW;
END $function$;
