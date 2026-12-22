CREATE OR REPLACE FUNCTION public.notesapp_request_account_schedules()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF NEW.task_preference_version = 0 THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND NEW.task_preference_version = OLD.task_preference_version THEN RETURN NULL; END IF;
  INSERT INTO public.schedule_requests (id, account_id, preference_version)
  VALUES (gen_random_uuid(), NEW.account_id, NEW.task_preference_version)
  ON CONFLICT (account_id) DO UPDATE SET preference_version = excluded.preference_version,
    requested_at = excluded.requested_at, after_workspace = NULL, after_task = NULL;
  RETURN NULL;
END
$function$;
