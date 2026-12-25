ALTER TABLE "publications" ADD COLUMN "folder_left_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "publications" ADD COLUMN "folder_since" timestamp with time zone;
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_check_filled_folder(p_workspace_id uuid, p_publication_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
	v_folder text;
	v_since timestamptz;
	v_left timestamptz;
	v_history_removed boolean;
BEGIN
	IF coalesce(public.notesapp_member_role(p_workspace_id), '') NOT IN ('owner', 'admin', 'editor') THEN
		RAISE EXCEPTION 'notesapp: only a member who can change notes checks a folder link'
			USING ERRCODE = '42501';
	END IF;
	SELECT p.scope_path, coalesce(p.folder_since, p.created_at),
		p.folder_since IS NULL AND EXISTS (
			SELECT 1 FROM public.purge_markers m
			WHERE m.workspace_id = p_workspace_id AND m.purged_at > p.created_at
		)
	INTO v_folder, v_since, v_history_removed
	FROM public.publications p
	WHERE p.workspace_id = p_workspace_id AND p.id = p_publication_id
		AND p.scope_kind = 'folder' AND p.revoked_at IS NULL
		AND p.taken_down_at IS NULL AND p.folder_left_at IS NULL
	FOR UPDATE;
	SELECT max(p.left_at) INTO v_left
	FROM (
		SELECT DISTINCT r.file_id FROM public.revisions r
		JOIN public.files f
			ON f.workspace_id = r.workspace_id AND f.id = r.file_id AND f.kind = 'note'
		WHERE r.workspace_id = p_workspace_id AND NOT r.deleted
			AND starts_with(r.path, v_folder || '/')
	) seen
	CROSS JOIN LATERAL public.notesapp_note_places(p_workspace_id, seen.file_id, v_since) p
	WHERE NOT p.deleted AND starts_with(p.path, v_folder || '/')
		AND (p.next_deleted OR NOT starts_with(p.next_path, v_folder || '/'))
		AND p.left_at > v_since;
	IF v_left IS NULL AND NOT v_history_removed THEN
		RETURN;
	END IF;
	IF v_left IS NOT NULL AND public.notesapp_notes_were_in_folder(
		p_workspace_id, v_folder, v_folder,
		greatest(v_since, v_left - interval '15 minutes'),
		v_left, NULL, NULL
	) THEN
		RETURN;
	END IF;
	UPDATE public.publications SET folder_left_at = clock_timestamp()
	WHERE workspace_id = p_workspace_id AND id = p_publication_id;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_check_filled_folder(uuid, uuid) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_check_filled_folder(uuid, uuid) TO notesapp_app;
--> statement-breakpoint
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
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_cleanup_publications(timestamp with time zone) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_cleanup_publications(timestamp with time zone) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_folder_links(p_workspace_id uuid)
 RETURNS TABLE(publication_id uuid, scope_path text, closed boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
	SELECT p.id, p.scope_path, p.folder_left_at IS NOT NULL
	FROM public.publications p
	WHERE p.workspace_id = p_workspace_id
		AND public.notesapp_member_role(p_workspace_id) IN ('owner', 'admin', 'editor')
		AND p.scope_kind = 'folder'
		AND p.revoked_at IS NULL AND p.taken_down_at IS NULL
		AND (p.expires_at IS NULL OR p.expires_at > clock_timestamp())
	ORDER BY p.created_at, p.id
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_folder_links(uuid) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_folder_links(uuid) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_follow_folder(p_workspace_id uuid, p_publication_id uuid, p_folder text, p_device_id text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
	v_former text;
	v_since timestamptz;
	v_now timestamptz := clock_timestamp();
BEGIN
	IF coalesce(public.notesapp_member_role(p_workspace_id), '') NOT IN ('owner', 'admin', 'editor') THEN
		RAISE EXCEPTION 'notesapp: only a member who can change notes moves a folder link'
			USING ERRCODE = '42501';
	END IF;
	SELECT p.scope_path, coalesce(p.folder_since, p.created_at) INTO v_former, v_since
	FROM public.publications p
	WHERE p.workspace_id = p_workspace_id AND p.id = p_publication_id
		AND p.scope_kind = 'folder' AND p.revoked_at IS NULL
		AND p.taken_down_at IS NULL AND p.folder_left_at IS NULL
	FOR UPDATE;
	IF v_former IS NULL THEN
		RETURN;
	END IF;
	IF p_folder <> '' AND NOT starts_with(v_former, p_folder || '/') AND NOT EXISTS (
		SELECT 1 FROM public.files f
		WHERE f.workspace_id = p_workspace_id AND f.kind = 'note' AND f.deleted
			AND f.head_revision_id IS NOT NULL
			AND starts_with(f.path, p_folder || '/')
	) AND public.notesapp_notes_were_in_folder(
		p_workspace_id, p_folder, v_former,
		greatest(v_since, v_now - interval '15 minutes'), 'infinity',
		public.notesapp_current_account(), p_device_id
	) THEN
		UPDATE public.publications
		SET scope_path = p_folder, folder_since = v_now
		WHERE workspace_id = p_workspace_id AND id = p_publication_id;
	ELSE
		UPDATE public.publications SET folder_left_at = v_now
		WHERE workspace_id = p_workspace_id AND id = p_publication_id;
	END IF;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_follow_folder(uuid, uuid, text, text) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_follow_folder(uuid, uuid, text, text) TO notesapp_app;
--> statement-breakpoint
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
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_list_reports() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_list_reports() TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_note_places(p_workspace_id uuid, p_file_id uuid, p_after timestamp with time zone)
 RETURNS TABLE(path text, deleted boolean, came_at timestamp with time zone, next_path text, next_deleted boolean, left_at timestamp with time zone, left_by uuid, left_with text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
	SELECT r.path, r.deleted, c.server_time,
		lead(r.path) OVER later, lead(r.deleted) OVER later,
		lead(c.server_time) OVER later,
		lead(c.actor_account_id) OVER later, lead(c.device_id) OVER later
	FROM public.revisions r
	JOIN public.changesets c
		ON c.workspace_id = r.workspace_id AND c.id = r.changeset_id
	WHERE r.workspace_id = p_workspace_id AND r.file_id = p_file_id
		AND r.server_time >= coalesce((
			SELECT max(b.server_time) FROM public.revisions b
			WHERE b.workspace_id = p_workspace_id AND b.file_id = p_file_id
				AND b.server_time <= p_after
		), '-infinity')
		AND NOT EXISTS (
			SELECT 1 FROM public.revision_parents e
			JOIN public.revisions n
				ON n.workspace_id = e.workspace_id AND n.id = e.child_id
			WHERE e.workspace_id = r.workspace_id AND e.parent_id = r.id
				AND n.changeset_id = r.changeset_id
		)
	WINDOW later AS (ORDER BY c.cursor)
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_note_places(uuid, uuid, timestamp with time zone) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_notes_were_in_folder(p_workspace_id uuid, p_folder text, p_former text, p_after timestamp with time zone, p_before timestamp with time zone, p_account_id uuid, p_device_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
	SELECT coalesce(bool_and(EXISTS (
		SELECT 1 FROM public.notesapp_note_places(p_workspace_id, f.id, p_after) p
		WHERE NOT p.deleted AND starts_with(p.path, p_former || '/')
			AND (p.next_deleted OR NOT starts_with(p.next_path, p_former || '/'))
			AND p.came_at < p_before AND p.left_at > p_after
			AND (p_device_id IS NULL
				OR (p.left_by = p_account_id AND p.left_with = p_device_id))
	)), false)
	FROM public.files f
	WHERE f.workspace_id = p_workspace_id AND f.kind = 'note'
		AND NOT f.deleted AND f.head_revision_id IS NOT NULL
		AND starts_with(f.path, p_folder || '/')
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_notes_were_in_folder(uuid, text, text, timestamp with time zone, timestamp with time zone, uuid, text) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_open_folder_again(p_workspace_id uuid, p_publication_id uuid, p_limit integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
	IF coalesce(public.notesapp_member_role(p_workspace_id), '') NOT IN ('owner', 'admin', 'editor') THEN
		RAISE EXCEPTION 'notesapp: only a member who can change notes opens a folder link again'
			USING ERRCODE = '42501';
	END IF;
	UPDATE public.publications p
	SET folder_left_at = NULL, folder_since = clock_timestamp()
	WHERE p.workspace_id = p_workspace_id AND p.id = p_publication_id
		AND p.scope_kind = 'folder' AND p.revoked_at IS NULL
		AND p.taken_down_at IS NULL AND p.folder_left_at IS NOT NULL
		AND (p.expires_at IS NULL OR p.expires_at > clock_timestamp())
		AND (
			SELECT count(*) FROM public.publications o
			WHERE o.workspace_id = p_workspace_id
				AND o.revoked_at IS NULL AND o.folder_left_at IS NULL
		) < p_limit
		AND public.notesapp_notes_were_in_folder(
			p_workspace_id, p.scope_path, p.scope_path,
			greatest(coalesce(p.folder_since, p.created_at),
				p.folder_left_at - interval '15 minutes'),
			p.folder_left_at, NULL, NULL);
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_open_folder_again(uuid, uuid, integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_open_folder_again(uuid, uuid, integer) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_publication_by_token(p_token_digest text)
 RETURNS TABLE(publication_id uuid, workspace_id uuid, owner_account_id uuid, scope_kind text, scope_file_id uuid, scope_path text, password_protected boolean, created_at timestamp with time zone, expires_at timestamp with time zone, revoked_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		RETURN QUERY
		SELECT pub.id, pub.workspace_id, pub.owner_account_id,
			pub.scope_kind::text, pub.scope_file_id, pub.scope_path,
			pub.password_digest IS NOT NULL,
			pub.created_at, pub.expires_at, pub.revoked_at
		FROM public.publications pub
		JOIN public.accounts a
			ON a.id = public.notesapp_workspace_owner(pub.workspace_id)
		WHERE pub.token_digest = p_token_digest
			AND pub.folder_left_at IS NULL
			AND public.notesapp_effective_standing(a) = 'active'
			AND (a.plan_limits ->> 'publishing')::boolean IS DISTINCT FROM false;
	END;
	$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_publication_by_token(text) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_publication_by_token(text) TO notesapp_app;
--> statement-breakpoint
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
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_report_publication(text, text, text, text) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_report_publication(text, text, text, text) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 105; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_folder_keeps_notes(p_workspace_id uuid, p_publication_id uuid, p_except uuid[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
	WITH link AS (
		SELECT p.scope_path || '/' AS prefix,
			greatest(coalesce(p.folder_since, p.created_at),
				clock_timestamp() - interval '15 minutes') AS since
		FROM public.publications p
		WHERE p.workspace_id = p_workspace_id AND p.id = p_publication_id
			AND public.notesapp_member_role(p_workspace_id) IN ('owner', 'admin', 'editor')
	), first_left AS (
		SELECT min(s.left_at) AS at
		FROM link l
		JOIN LATERAL (
			SELECT DISTINCT r.file_id FROM public.changesets c
			JOIN public.revisions r
				ON r.workspace_id = c.workspace_id AND r.changeset_id = c.id
			JOIN public.files f
				ON f.workspace_id = r.workspace_id AND f.id = r.file_id AND f.kind = 'note'
			WHERE c.workspace_id = p_workspace_id AND c.server_time > l.since
				AND (r.deleted OR NOT starts_with(r.path, l.prefix))
		) recent ON true
		CROSS JOIN LATERAL public.notesapp_note_places(p_workspace_id, recent.file_id, l.since) s
		WHERE NOT s.deleted AND starts_with(s.path, l.prefix)
			AND (s.next_deleted OR NOT starts_with(s.next_path, l.prefix))
			AND s.left_at > l.since
	)
	SELECT EXISTS (
		SELECT 1 FROM link l
		CROSS JOIN first_left o
		JOIN public.files f ON f.workspace_id = p_workspace_id
			AND f.kind = 'note' AND NOT f.deleted AND f.head_revision_id IS NOT NULL
			AND starts_with(f.path, l.prefix) AND f.id <> ALL(p_except)
		WHERE o.at IS NULL OR EXISTS (
			SELECT 1 FROM public.notesapp_note_places(p_workspace_id, f.id, o.at) s
			WHERE NOT s.deleted AND starts_with(s.path, l.prefix)
				AND s.came_at < o.at AND (s.left_at IS NULL OR s.left_at >= o.at)
		)
	)
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_folder_keeps_notes(uuid, uuid, uuid[]) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_folder_keeps_notes(uuid, uuid, uuid[]) TO notesapp_app;
