-- The retention run keeps a taken down link for 30 days, so its owner sees
-- the takedown. A link whose notes left its folder stays 30 days as well, and
-- a closed report too.
CREATE OR REPLACE FUNCTION public.notesapp_cleanup_publications(p_cutoff timestamp with time zone)
 RETURNS TABLE(expired_links bigint, expired_tickets bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		v_links bigint := 0;
		v_expired bigint := 0;
		v_revoked bigint := 0;
		v_left bigint := 0;
		v_tickets bigint := 0;
		v_kept timestamptz := p_cutoff - interval '30 days';
	BEGIN
		DELETE FROM public.publications WHERE expires_at < p_cutoff
			AND (taken_down_at IS NULL OR taken_down_at < v_kept)
			AND (folder_left_at IS NULL OR folder_left_at < v_kept);
		GET DIAGNOSTICS v_expired = ROW_COUNT;
		DELETE FROM public.publications WHERE revoked_at < p_cutoff
			AND (taken_down_at IS NULL OR taken_down_at < v_kept);
		GET DIAGNOSTICS v_revoked = ROW_COUNT;
		DELETE FROM public.publications WHERE folder_left_at < v_kept
			AND (taken_down_at IS NULL OR taken_down_at < v_kept);
		GET DIAGNOSTICS v_left = ROW_COUNT;
		v_links := v_expired + v_revoked + v_left;
		DELETE FROM public.reading_tickets WHERE expires_at < p_cutoff;
		GET DIAGNOSTICS v_tickets = ROW_COUNT;
		DELETE FROM public.publication_reports WHERE closed_at < v_kept;
		RETURN QUERY SELECT v_links, v_tickets;
	END;
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_cleanup_publications(timestamp with time zone) TO notesapp_app;
