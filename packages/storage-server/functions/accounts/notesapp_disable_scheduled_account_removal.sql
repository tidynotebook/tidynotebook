CREATE OR REPLACE FUNCTION public.notesapp_disable_scheduled_account_removal()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_is_operator() THEN
    RAISE EXCEPTION 'notesapp: only the operator can stop scheduled account removal'
      USING ERRCODE = '42501';
  END IF;
  PERFORM public.notesapp_lock_installation();
  UPDATE public.installation_settings SET scheduled_account_removal = false
    WHERE scheduled_account_removal;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_disable_scheduled_account_removal() TO notesapp_app;
