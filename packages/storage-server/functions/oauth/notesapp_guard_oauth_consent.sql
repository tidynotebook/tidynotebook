-- Token issue can update last use for a locked account. It gives no new access.
CREATE OR REPLACE FUNCTION public.notesapp_guard_oauth_consent()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.notesapp_oauth_lock_pair(OLD.client_id, OLD.user_id);
    DELETE FROM public.auth_oauth_access_token WHERE client_id = OLD.client_id AND user_id = OLD.user_id;
    DELETE FROM public.auth_oauth_refresh_token WHERE client_id = OLD.client_id AND user_id = OLD.user_id;
    DELETE FROM public.auth_verification WHERE value LIKE '{%' AND (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->>'type' = 'authorization_code'
      AND (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->'query'->>'client_id' = OLD.client_id AND (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->>'userId' = OLD.user_id;
    RETURN OLD;
  END IF;
  PERFORM public.notesapp_oauth_lock_pair(NEW.client_id, NEW.user_id);
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'last_used_at') = (to_jsonb(OLD) - 'last_used_at') THEN
    RETURN NEW;
  END IF;
  IF NOT public.notesapp_oauth_consent_allowed(NEW.user_id) THEN
    RAISE EXCEPTION 'notesapp: OAuth consent is refused' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $function$;
