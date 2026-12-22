-- Retention cleanup for sync snapshots and incremental change records.
--
-- A snapshot is a short lived materialized download state: its items are paged
-- without holding a database transaction open, and the rows expire after 15
-- minutes. Incremental change records are kept for 90 days; an older cursor
-- needs a fresh snapshot. This SECURITY DEFINER function removes both, because
-- the runtime role holds no DELETE right on `sync_changes` and a cleanup run
-- carries no single workspace membership. Snapshot items vanish through the
-- delete cascade on `snapshots.token_hash`.
--
-- The function never touches revisions, contents, receipts, or purge markers,
-- so saved history stays valid beyond the event window.
CREATE OR REPLACE FUNCTION public.notesapp_cleanup_sync(p_snapshot_cutoff timestamp with time zone, p_changes_cutoff timestamp with time zone)
 RETURNS TABLE(expired_snapshots bigint, old_changes bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		v_snapshots bigint := 0;
		v_changes bigint := 0;
	BEGIN
		DELETE FROM public.snapshots WHERE expires_at < p_snapshot_cutoff;
		GET DIAGNOSTICS v_snapshots = ROW_COUNT;
		DELETE FROM public.sync_changes WHERE committed_at < p_changes_cutoff;
		GET DIAGNOSTICS v_changes = ROW_COUNT;
		RETURN QUERY SELECT v_snapshots, v_changes;
	END;
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_cleanup_sync(timestamp with time zone, timestamp with time zone) TO notesapp_app;
