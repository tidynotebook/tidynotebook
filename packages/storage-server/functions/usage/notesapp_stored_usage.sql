-- The stored totals of one month for one account and for the installation.
-- A month with no row answers zero, and no account answers zero for the
-- account.
CREATE OR REPLACE FUNCTION public.notesapp_stored_usage(p_month date, p_account_id uuid)
 RETURNS TABLE(account_published_transfer_bytes bigint, account_download_bytes bigint, account_object_writes bigint, account_object_reads bigint, installation_published_transfer_bytes bigint, installation_download_bytes bigint, installation_object_writes bigint, installation_object_reads bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT coalesce(a.published_transfer_bytes, 0),
			coalesce(a.download_bytes, 0),
			coalesce(a.object_writes, 0),
			coalesce(a.object_reads, 0),
			coalesce(i.published_transfer_bytes, 0),
			coalesce(i.download_bytes, 0),
			coalesce(i.object_writes, 0),
			coalesce(i.object_reads, 0)
		FROM (SELECT 1) AS one
		LEFT JOIN public.monthly_usage a
			ON a.month = p_month AND a.account_id = p_account_id
		LEFT JOIN public.monthly_usage i
			ON i.month = p_month AND i.account_id IS NULL
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_stored_usage(date, uuid) TO notesapp_app;
