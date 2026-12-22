CREATE OR REPLACE FUNCTION public.notesapp_release_hosted_plan_writer(p_writer_epoch bigint, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  current_epoch bigint;
BEGIN
  IF public.notesapp_is_operator() IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'notesapp: only the operator can release the hosted plan writer' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR char_length(p_reason) > 500 OR p_reason !~ '[^[:space:]]' THEN
    RAISE EXCEPTION 'notesapp: a release reason must contain 1 to 500 characters' USING ERRCODE = '22023';
  END IF;
  PERFORM public.notesapp_lock_installation();
  SELECT hosted_plan_writer_epoch INTO STRICT current_epoch
    FROM public.installation_settings WHERE id FOR UPDATE;
  IF p_writer_epoch IS DISTINCT FROM current_epoch OR current_epoch = 0 THEN RETURN false; END IF;
  UPDATE public.installation_settings SET hosted_plan_writer_active = false
    WHERE id AND hosted_plan_writer_active;
  IF FOUND THEN
    INSERT INTO public.hosted_plan_writer_releases (writer_epoch, released_at, actor, reason)
      VALUES (current_epoch, clock_timestamp(), 'operator', p_reason);
  END IF;
  RETURN true;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_release_hosted_plan_writer(bigint, text) TO notesapp_app;
