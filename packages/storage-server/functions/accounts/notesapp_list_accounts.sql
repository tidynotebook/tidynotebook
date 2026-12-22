CREATE OR REPLACE FUNCTION public.notesapp_list_accounts()
 RETURNS TABLE(account_id uuid, email text, name text, installation_role text, state text, created_at timestamp with time zone, last_active_at timestamp with time zone, used_bytes bigint, limit_bytes bigint, standing text, removal_at timestamp with time zone, text_limit_bytes bigint, published_transfer_limit_bytes bigint, download_limit_bytes bigint, teams boolean, collaboration boolean, controls_revision bigint, trial_ends_at timestamp with time zone, trial_ended_at timestamp with time zone, trial_state text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		PERFORM public.notesapp_require_administrator();
		RETURN QUERY
		SELECT a.id, u.email, u.name, a.installation_role::text, a.state::text,
			a.created_at,
			(SELECT max(s.updated_at) FROM public.auth_session s
				WHERE s.user_id = ai.auth_user_id),
			coalesce((SELECT sum(w.bytes_used) FROM public.workspace_usage w
				JOIN public.memberships m ON m.workspace_id = w.workspace_id
				WHERE m.account_id = a.id AND m.role = 'owner'), 0)::bigint,
			a.limit_bytes,
			public.notesapp_effective_standing(a)::text,
			CASE WHEN public.notesapp_effective_standing(a) = 'locked' AND a.trial_ended_at IS NULL AND a.trial_ends_at IS NOT NULL THEN coalesce(a.removal_at, a.trial_removal_at) ELSE a.removal_at END,
			a.text_limit_bytes,
			a.published_transfer_limit_bytes,
			a.download_limit_bytes,
			a.teams,
			a.collaboration,
			a.controls_revision, a.trial_ends_at, a.trial_ended_at, public.notesapp_trial_state(a)
		FROM public.accounts a
		LEFT JOIN public.account_identities ai ON ai.account_id = a.id
		LEFT JOIN public.auth_user u ON u.id = ai.auth_user_id
		WHERE a.removed_at IS NULL
		ORDER BY a.created_at, a.id;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_list_accounts() TO notesapp_app;
