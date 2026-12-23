CREATE OR REPLACE FUNCTION public.notesapp_oauth_session_deleting()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE c record;
BEGIN
  PERFORM public.notesapp_lock_account(public.notesapp_oauth_account(OLD.user_id));
  FOR c IN SELECT client_id FROM public.auth_oauth_access_token WHERE user_id = OLD.user_id
    UNION SELECT client_id FROM public.auth_oauth_refresh_token WHERE user_id = OLD.user_id ORDER BY client_id LOOP
    PERFORM public.notesapp_oauth_lock_pair(c.client_id, OLD.user_id);
  END LOOP;
  RETURN OLD;
END $function$;
