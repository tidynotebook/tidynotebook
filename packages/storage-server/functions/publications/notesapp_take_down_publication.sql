-- Takes down the link of one open report, for an administrator. The link
-- stops at once and every open report of it closes. A link that its owner
-- already revoked stays as it is. The action goes to the trail of the owner.
CREATE OR REPLACE FUNCTION public.notesapp_take_down_publication(p_report_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		v_workspace uuid;
		v_publication uuid;
		v_owner uuid;
	BEGIN
		PERFORM public.notesapp_require_administrator();
		SELECT r.workspace_id, r.publication_id INTO v_workspace, v_publication
		FROM public.publication_reports r
		WHERE r.id = p_report_id AND r.closed_at IS NULL;
		IF v_publication IS NULL THEN
			RETURN false;
		END IF;
		UPDATE public.publications
		SET revoked_at = now(), taken_down_at = now()
		WHERE workspace_id = v_workspace AND id = v_publication
			AND revoked_at IS NULL
		RETURNING owner_account_id INTO v_owner;
		UPDATE public.publication_reports SET closed_at = now()
		WHERE workspace_id = v_workspace AND publication_id = v_publication
			AND closed_at IS NULL;
		IF v_owner IS NOT NULL THEN
			PERFORM public.notesapp_audit_administration(v_owner, 'take_down_link');
		END IF;
		RETURN true;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_take_down_publication(uuid) TO notesapp_app;
