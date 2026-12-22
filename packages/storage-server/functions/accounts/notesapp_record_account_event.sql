CREATE OR REPLACE FUNCTION public.notesapp_record_account_event(p_account_id uuid, p_kind public.account_event_kind)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		PERFORM pg_advisory_xact_lock(hashtext('notesapp:account-events')::bigint);
		INSERT INTO public.account_events (cursor, account_id, kind)
		SELECT coalesce(max(e.cursor), 0) + 1, p_account_id, p_kind
		FROM public.account_events e;
	END
	$function$;
