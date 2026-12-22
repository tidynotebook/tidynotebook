CREATE OR REPLACE FUNCTION public.notesapp_account_controls(p_account_id uuid, p_month date)
 RETURNS TABLE(account_id uuid, email text, installation_role text, state text, created_at timestamp with time zone, standing text, removal_at timestamp with time zone, limit_bytes bigint, text_limit_bytes bigint, published_transfer_limit_bytes bigint, download_limit_bytes bigint, teams boolean, collaboration boolean, controls_revision bigint, trial_ends_at timestamp with time zone, trial_ended_at timestamp with time zone, trial_state text, used_bytes bigint, text_bytes bigint, published_transfer_bytes bigint, download_bytes bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		IF NOT public.notesapp_is_administrator()
			AND NOT public.notesapp_is_operator() THEN
			RAISE EXCEPTION 'notesapp: only an administrator or the operator can read the controls'
				USING ERRCODE = '42501';
		END IF;
		RETURN QUERY
		SELECT a.id, u.email, a.installation_role::text, a.state::text,
			a.created_at, public.notesapp_effective_standing(a)::text,
			CASE WHEN public.notesapp_effective_standing(a) = 'locked' AND a.trial_ended_at IS NULL AND a.trial_ends_at IS NOT NULL THEN coalesce(a.removal_at, a.trial_removal_at) ELSE a.removal_at END, a.limit_bytes, a.text_limit_bytes,
			a.published_transfer_limit_bytes, a.download_limit_bytes,
			a.teams, a.collaboration, a.controls_revision, a.trial_ends_at, a.trial_ended_at, public.notesapp_trial_state(a),
			coalesce((SELECT sum(w.bytes_used) FROM public.workspace_usage w
				JOIN public.memberships m ON m.workspace_id = w.workspace_id
				WHERE m.account_id = a.id AND m.role = 'owner'), 0)::bigint,
			coalesce((SELECT sum(w.text_bytes) FROM public.workspace_usage w
				JOIN public.memberships m ON m.workspace_id = w.workspace_id
				WHERE m.account_id = a.id AND m.role = 'owner'), 0)::bigint,
			coalesce(mu.published_transfer_bytes, 0)::bigint,
			coalesce(mu.download_bytes, 0)::bigint
		FROM public.accounts a
		LEFT JOIN public.account_identities ai ON ai.account_id = a.id
		LEFT JOIN public.auth_user u ON u.id = ai.auth_user_id
		LEFT JOIN public.monthly_usage mu
			ON mu.account_id = a.id AND mu.month = p_month
		WHERE a.id = p_account_id AND a.removed_at IS NULL;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_account_controls(uuid, date) TO notesapp_app;
