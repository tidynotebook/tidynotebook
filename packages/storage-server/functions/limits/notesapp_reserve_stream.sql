CREATE OR REPLACE FUNCTION public.notesapp_reserve_stream(p_id uuid, p_account_id uuid, p_ttl_ms integer, p_limit integer)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
    SELECT public.notesapp_reserve_stream(p_id, p_account_id, NULL, p_ttl_ms, p_limit)
  $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_reserve_stream(uuid, uuid, integer, integer) TO notesapp_app;
CREATE OR REPLACE FUNCTION public.notesapp_reserve_stream(p_id uuid, p_account_id uuid, p_tab_id uuid, p_ttl_ms integer, p_limit integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  DECLARE
    held integer;
  BEGIN
    PERFORM pg_advisory_xact_lock(
      hashtext('notesapp:stream:' || p_account_id::text)::bigint);
    DELETE FROM public.stream_reservations
      WHERE account_id = p_account_id
        AND (expires_at <= clock_timestamp() OR tab_id = p_tab_id);
    SELECT count(*) INTO held FROM public.stream_reservations
      WHERE account_id = p_account_id;
    IF held >= p_limit THEN
      RETURN false;
    END IF;
    INSERT INTO public.stream_reservations (id, account_id, tab_id, expires_at)
      VALUES (p_id, p_account_id, p_tab_id,
        clock_timestamp() + p_ttl_ms * interval '1 millisecond');
    RETURN true;
  END
  $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_reserve_stream(uuid, uuid, uuid, integer, integer) TO notesapp_app;
