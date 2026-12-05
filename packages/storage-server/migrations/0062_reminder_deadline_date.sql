CREATE OR REPLACE FUNCTION public.notesapp_deadline_label(due_day date, due_time text, zone text, reference_time timestamptz)
RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE WHEN due_day IS NULL THEN 'Task reminder' ELSE
    CASE WHEN due_day < (reference_time AT TIME ZONE zone)::date OR
      (due_time IS NOT NULL AND public.notesapp_reminder_instant(due_day,due_time,zone) < reference_time)
      THEN 'Overdue since ' ELSE 'Due ' END ||
    to_char(due_day,'Dy FMDD Mon YYYY') ||
    CASE WHEN due_time IS NULL THEN '' ELSE ', ' || due_time END END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 63; $$;
