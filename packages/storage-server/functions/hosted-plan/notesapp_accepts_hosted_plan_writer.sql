CREATE OR REPLACE FUNCTION public.notesapp_accepts_hosted_plan_writer(p_writer_epoch bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  current_epoch bigint;
BEGIN
  IF public.notesapp_is_operator() IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'notesapp: only the operator can check the hosted plan writer' USING ERRCODE = '42501';
  END IF;
  PERFORM public.notesapp_lock_installation();
  SELECT CASE WHEN hosted_plan_writer_active THEN hosted_plan_writer_epoch END INTO STRICT current_epoch
    FROM public.installation_settings WHERE id FOR SHARE;
  RETURN p_writer_epoch IS NOT DISTINCT FROM current_epoch;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_accepts_hosted_plan_writer(bigint) TO notesapp_app;
