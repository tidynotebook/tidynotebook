-- A request that runs inside a former version of a function can reach this
-- trigger, which refuses its update in the same transaction.
CREATE OR REPLACE FUNCTION public.notesapp_require_hosted_plan_writer()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  current_epoch bigint;
BEGIN
  SELECT CASE WHEN hosted_plan_writer_active THEN hosted_plan_writer_epoch END INTO STRICT current_epoch
    FROM public.installation_settings WHERE id FOR SHARE;
  IF (NEW.hosted_plan->>'writerEpoch')::bigint IS DISTINCT FROM current_epoch THEN
    RAISE EXCEPTION 'notesapp: the hosted plan writer epoch changed' USING ERRCODE = '40001';
  END IF;
  RETURN NEW;
END $function$;
