-- The totals of the installation for one month, for the operator API (record
-- 0193). A month with no row answers zero for each total.
CREATE OR REPLACE FUNCTION public.notesapp_operator_totals(p_month date)
 RETURNS TABLE(published_transfer_bytes bigint, download_bytes bigint, object_writes bigint, object_reads bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		IF NOT public.notesapp_is_operator() THEN
			RAISE EXCEPTION 'notesapp: only the operator can read the totals'
				USING ERRCODE = '42501';
		END IF;
		RETURN QUERY
		SELECT coalesce(max(mu.published_transfer_bytes), 0)::bigint,
			coalesce(max(mu.download_bytes), 0)::bigint,
			coalesce(max(mu.object_writes), 0)::bigint,
			coalesce(max(mu.object_reads), 0)::bigint
		FROM public.monthly_usage mu
		WHERE mu.month = p_month AND mu.account_id IS NULL;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_operator_totals(date) TO notesapp_app;
