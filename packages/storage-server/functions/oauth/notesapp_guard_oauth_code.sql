CREATE OR REPLACE FUNCTION public.notesapp_guard_oauth_code()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v jsonb;
BEGIN
  IF TG_OP = 'DELETE' THEN
    BEGIN v := OLD.value::jsonb; EXCEPTION WHEN invalid_text_representation THEN RETURN OLD; END;
    IF v->>'type' = 'authorization_code' THEN
      PERFORM public.notesapp_oauth_lock_pair(v->'query'->>'client_id', v->>'userId');
    END IF;
    RETURN OLD;
  END IF;
  BEGIN v := NEW.value::jsonb; EXCEPTION WHEN invalid_text_representation THEN RETURN NEW; END;
  IF v->>'type' = 'authorization_code' THEN
    PERFORM public.notesapp_oauth_lock_pair(v->'query'->>'client_id', v->>'userId');
    IF NOT public.notesapp_oauth_consent_allowed(v->>'userId') THEN
      RAISE EXCEPTION 'notesapp: OAuth code issuance is refused' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $function$;
