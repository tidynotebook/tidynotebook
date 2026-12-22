CREATE OR REPLACE FUNCTION public.notesapp_reminder_instant(local_day date, local_time text, zone text)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 STABLE STRICT
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE wanted timestamp := local_day + local_time::time;
  approximate timestamptz := wanted AT TIME ZONE 'UTC';
  earlier timestamptz;
  later timestamptz;
  candidate timestamptz;
BEGIN
  -- The offsets on either side of a clock change yield both possible instants.
  earlier := approximate + (((approximate - interval '48 hours') AT TIME ZONE 'UTC') - ((approximate - interval '48 hours') AT TIME ZONE zone));
  later := approximate + (((approximate + interval '48 hours') AT TIME ZONE 'UTC') - ((approximate + interval '48 hours') AT TIME ZONE zone));
  SELECT min(i) INTO candidate FROM unnest(ARRAY[earlier,later]) i WHERE i AT TIME ZONE zone = wanted;
  IF candidate IS NOT NULL THEN RETURN candidate; END IF;
  SELECT min(i) INTO candidate FROM generate_series(least(earlier,later),greatest(earlier,later),interval '1 minute') AS i
    WHERE i AT TIME ZONE zone >= wanted;
  RETURN candidate;
END $function$;
