-- Stores one report of a link that opens now. A token of no link, of a
-- revoked link or of an expired link stores nothing, and so does a link that
-- already holds 20 open reports. The function answers nothing in every case,
-- so the reader gets one answer.
CREATE OR REPLACE FUNCTION public.notesapp_report_publication(p_token_digest text, p_reason text, p_note text, p_sealed_address text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		v_workspace uuid;
		v_publication uuid;
	BEGIN
		SELECT pub.workspace_id, pub.id INTO v_workspace, v_publication
		FROM public.publications pub
		WHERE pub.token_digest = p_token_digest
			AND pub.revoked_at IS NULL AND pub.folder_left_at IS NULL
			AND (pub.expires_at IS NULL OR pub.expires_at > now());
		IF v_publication IS NULL THEN
			RETURN;
		END IF;
		IF (SELECT count(*) FROM public.publication_reports r
			WHERE r.workspace_id = v_workspace
				AND r.publication_id = v_publication
				AND r.closed_at IS NULL) >= 20 THEN
			RETURN;
		END IF;
		INSERT INTO public.publication_reports
			(id, workspace_id, publication_id, reason, note, sealed_address)
		VALUES (gen_random_uuid(), v_workspace, v_publication,
			p_reason::public.report_reason, nullif(p_note, ''), p_sealed_address);
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_report_publication(text, text, text, text) TO notesapp_app;
