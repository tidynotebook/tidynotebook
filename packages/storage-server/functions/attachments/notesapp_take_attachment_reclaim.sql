-- Takes the queued rows of deleted workspaces. The caller unlinks the bytes
-- inside the same transaction, so a failed unlink returns the rows.
CREATE OR REPLACE FUNCTION public.notesapp_take_attachment_reclaim(p_limit integer)
 RETURNS TABLE(workspace_id uuid, object_id uuid, digest text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		DELETE FROM public.attachment_reclaim_queue q
		WHERE (q.workspace_id, q.object_id) IN (
			SELECT t.workspace_id, t.object_id
			FROM public.attachment_reclaim_queue t
			ORDER BY t.queued_at, t.workspace_id, t.object_id
			LIMIT greatest(p_limit, 0)
		)
		RETURNING q.workspace_id, q.object_id, q.digest;
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_take_attachment_reclaim(integer) TO notesapp_app;
