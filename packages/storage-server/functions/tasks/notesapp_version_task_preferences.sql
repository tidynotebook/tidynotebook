CREATE OR REPLACE FUNCTION public.notesapp_version_task_preferences()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.task_preference_version := CASE
      WHEN ROW(NEW.time_zone, NEW.time_zone_automatic, NEW.automatic_reminder_minutes)
        IS DISTINCT FROM ROW(NULL::text, true, 0) THEN 1 ELSE 0 END;
  ELSE
    NEW.task_preference_version := OLD.task_preference_version;
    IF ROW(NEW.time_zone, NEW.time_zone_automatic, NEW.automatic_reminder_minutes)
      IS DISTINCT FROM ROW(OLD.time_zone, OLD.time_zone_automatic, OLD.automatic_reminder_minutes) THEN
      NEW.task_preference_version := OLD.task_preference_version + 1;
    END IF;
  END IF;
  RETURN NEW;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_version_task_preferences() TO PUBLIC;
