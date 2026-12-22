-- Closes one open report and keeps its link, for an administrator.
CREATE OR REPLACE FUNCTION public.notesapp_dismiss_report(p_report_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		PERFORM public.notesapp_require_administrator();
		UPDATE public.publication_reports SET closed_at = now()
		WHERE id = p_report_id AND closed_at IS NULL;
		RETURN FOUND;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_dismiss_report(uuid) TO notesapp_app;
