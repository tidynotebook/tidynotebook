CREATE OR REPLACE FUNCTION public.notesapp_guard_oauth_token()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE c text; u text;
BEGIN
  c := CASE WHEN TG_OP = 'DELETE' THEN OLD.client_id ELSE NEW.client_id END;
  u := CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
  IF NOT public.notesapp_oauth_pair_held(c, u) THEN
    RAISE EXCEPTION 'notesapp: an OAuth token write needs its pair lock' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.client_id IS DISTINCT FROM OLD.client_id OR NEW.user_id IS DISTINCT FROM OLD.user_id) THEN
    RAISE EXCEPTION 'notesapp: an OAuth token keeps its owner' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT public.notesapp_oauth_issue_allowed(u) THEN
      RAISE EXCEPTION 'notesapp: OAuth issuance is refused' USING ERRCODE = '42501';
    END IF;
    UPDATE public.auth_oauth_client SET last_used_at = clock_timestamp() WHERE client_id = c;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $function$;
