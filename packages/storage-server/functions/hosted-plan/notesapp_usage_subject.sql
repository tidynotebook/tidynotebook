-- The account that a limit holds and its two limits: the
-- account itself, or the owner of a workspace for its reader path. A
-- removed account, and a workspace with no owner, answer no row.
CREATE OR REPLACE FUNCTION public.notesapp_usage_subject(p_account_id uuid, p_workspace_id uuid)
 RETURNS TABLE(account_id uuid, published_transfer_limit_bytes bigint, download_limit_bytes bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT a.id, a.published_transfer_limit_bytes, a.download_limit_bytes
		FROM public.accounts a
		WHERE a.id = coalesce(p_account_id,
				public.notesapp_workspace_owner(p_workspace_id))
			AND a.removed_at IS NULL
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_usage_subject(uuid, uuid) TO notesapp_app;
