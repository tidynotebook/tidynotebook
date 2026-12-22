CREATE OR REPLACE FUNCTION public.notesapp_claim_hosted_plan_writer()
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  writer_epoch bigint;
BEGIN
  IF public.notesapp_is_operator() IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'notesapp: only the operator can claim the hosted plan writer' USING ERRCODE = '42501';
  END IF;
  PERFORM public.notesapp_lock_installation();
  SELECT hosted_plan_writer_epoch + 1 INTO STRICT writer_epoch
    FROM public.installation_settings WHERE id FOR UPDATE;
  UPDATE public.installation_settings
    SET hosted_plan_writer_epoch = writer_epoch, hosted_plan_writer_active = true
    WHERE id;
  RETURN writer_epoch;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_claim_hosted_plan_writer() TO notesapp_app;
