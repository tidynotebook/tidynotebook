-- Lists the attachment objects whose bytes the reclaim may take. An object
-- that a purge marked unavailable is included, so the bytes of a permanently
-- deleted note do not stay on disk forever. `reclaimed_at` marks a row whose
-- bytes an earlier run already handled.
CREATE OR REPLACE FUNCTION public.notesapp_reclaim_attachments(p_cutoff timestamp with time zone)
 RETURNS TABLE(id uuid, workspace_id uuid, digest text, state text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT ao.id, ao.workspace_id, ao.digest, ao.state
		FROM public.attachment_objects ao
		WHERE ao.reclaimed_at IS NULL
		  AND (
		       ao.state = 'unavailable'
		    OR (ao.state = 'temporary' AND ao.created_at < p_cutoff)
		    OR (ao.state = 'finalized' AND ao.finalized_at < p_cutoff
		        AND NOT EXISTS (
		            SELECT 1 FROM public.contents c
		            WHERE c.workspace_id = ao.workspace_id AND c.object_id = ao.id
		        ))
		  );
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_reclaim_attachments(timestamp with time zone) TO notesapp_app;
