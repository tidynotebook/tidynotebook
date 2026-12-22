CREATE OR REPLACE FUNCTION public.notesapp_guard_reminder_channel_plan()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE allowed boolean;
BEGIN
  IF NEW.kind = 'webpush' THEN RETURN NEW; END IF;
  SELECT (a.plan_limits ->> 'externalReminders')::boolean INTO allowed
    FROM public.accounts a WHERE a.id = NEW.account_id FOR SHARE;
  IF allowed IS FALSE AND (TG_OP = 'INSERT' OR
      (NEW.enabled AND NOT OLD.enabled) OR
      NEW.kind IS DISTINCT FROM OLD.kind OR
      NEW.public_config IS DISTINCT FROM OLD.public_config OR
      NEW.sealed_config IS DISTINCT FROM OLD.sealed_config)
  THEN
    RAISE EXCEPTION 'notesapp: external reminders are unavailable' USING ERRCODE = 'NA009';
  END IF;
  RETURN NEW;
END $function$;
