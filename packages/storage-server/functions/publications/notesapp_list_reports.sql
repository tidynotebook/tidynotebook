-- Every open report, newest first, for an administrator. A row names its link
-- and the state of that link, and no fact of a note or of the workspace.
CREATE OR REPLACE FUNCTION public.notesapp_list_reports()
 RETURNS TABLE(report_id uuid, publication_id uuid, reason text, note text, sealed_address text, link_state text, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		PERFORM public.notesapp_require_administrator();
		RETURN QUERY
		SELECT r.id, r.publication_id, r.reason::text, r.note, r.sealed_address,
			CASE
				WHEN pub.taken_down_at IS NOT NULL THEN 'taken-down'
				WHEN pub.revoked_at IS NOT NULL
					OR pub.folder_left_at IS NOT NULL
					OR (pub.expires_at IS NOT NULL AND pub.expires_at <= now())
					THEN 'stopped'
				ELSE 'live'
			END,
			r.created_at
		FROM public.publication_reports r
		JOIN public.publications pub
			ON pub.workspace_id = r.workspace_id AND pub.id = r.publication_id
		WHERE r.closed_at IS NULL
		ORDER BY r.created_at DESC, r.id
		LIMIT 10000;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_list_reports() TO notesapp_app;
