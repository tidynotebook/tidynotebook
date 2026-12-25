ALTER TABLE "publications" ADD COLUMN "folder_left_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "publications" ADD COLUMN "folder_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "publications" ADD COLUMN "folder_empty" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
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
 RETURNS TABLE(publication_id uuid, scope_path text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
	SELECT p.id, p.scope_path
	FROM public.publications p
	WHERE p.workspace_id = p_workspace_id
		AND public.notesapp_member_role(p_workspace_id) IN ('owner', 'admin', 'editor')
		AND p.scope_kind = 'folder' AND p.folder_left_at IS NULL
		AND p.revoked_at IS NULL AND p.taken_down_at IS NULL
		AND (p.expires_at IS NULL OR p.expires_at > clock_timestamp())
	ORDER BY p.created_at, p.id
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_folder_links(uuid) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_folder_links(uuid) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_follow_folder(p_workspace_id uuid, p_publication_id uuid, p_folder text, p_device_id text, p_arrived uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
	v_former text;
	v_since timestamptz;
	v_empty boolean;
	v_recent timestamptz;
	v_first_left timestamptz;
	v_last_left timestamptz;
	v_left bigint;
	v_here uuid[];
	v_there uuid[];
BEGIN
	IF coalesce(public.notesapp_member_role(p_workspace_id), '') NOT IN ('owner', 'admin', 'editor') THEN
		RAISE EXCEPTION 'notesapp: only a member who can change notes moves a folder link'
			USING ERRCODE = '42501';
	END IF;
	SELECT p.scope_path, coalesce(p.folder_since, p.created_at), p.folder_empty
	INTO v_former, v_since, v_empty
	FROM public.publications p
	WHERE p.workspace_id = p_workspace_id AND p.id = p_publication_id
		AND p.scope_kind = 'folder' AND p.revoked_at IS NULL
		AND p.taken_down_at IS NULL AND p.folder_left_at IS NULL
	FOR UPDATE;
	IF NOT FOUND THEN
		RETURN;
	END IF;

	v_recent := greatest(v_since, clock_timestamp() - interval '15 minutes');
	v_here := ARRAY(
		SELECT f.id FROM public.files f
		WHERE f.workspace_id = p_workspace_id AND f.kind = 'note'
			AND NOT f.deleted AND f.head_revision_id IS NOT NULL
			AND starts_with(f.path, v_former || '/')
	);
	IF p_folder <> '' AND NOT starts_with(v_former, p_folder || '/') AND NOT EXISTS (
		SELECT 1 FROM public.files f
		WHERE f.workspace_id = p_workspace_id AND f.kind = 'note' AND f.deleted
			AND f.head_revision_id IS NOT NULL
			AND starts_with(f.path, p_folder || '/')
	) AND NOT EXISTS (
		-- Such a note holds the link, and this answer needs no history.
		SELECT 1 FROM public.files f
		JOIN public.revisions r
			ON r.workspace_id = f.workspace_id AND r.id = f.head_revision_id
		WHERE f.workspace_id = p_workspace_id AND f.id = ANY(v_here)
			AND r.server_time < v_recent
	) THEN
		v_there := ARRAY(
			SELECT f.id FROM public.files f
			WHERE f.workspace_id = p_workspace_id AND f.kind = 'note'
				AND NOT f.deleted AND f.head_revision_id IS NOT NULL
				AND starts_with(f.path, p_folder || '/')
		);
		SELECT min(o.left_at), max(o.left_at), count(*)
		INTO v_first_left, v_last_left, v_left
		FROM (
			SELECT max(s.left_at) AS left_at
			FROM public.notesapp_note_stays(p_workspace_id, v_there, v_former, v_recent) s
			WHERE s.went_out AND s.left_at > v_recent
				AND s.left_by = public.notesapp_current_account()
				AND s.left_with = p_device_id
			GROUP BY s.file_id
		) o;
		IF v_left > 0 AND v_left = cardinality(v_there) AND NOT EXISTS (
			SELECT 1
			FROM public.notesapp_note_stays(p_workspace_id, v_here, v_former, v_first_left) s
			WHERE s.came_at < v_first_left
				AND (s.left_at IS NULL OR s.left_at >= v_first_left)
		) AND NOT EXISTS (
			-- This device put a note here before its last note left, or wrote a new one
			-- in the same change: no rename. A note that comes from another folder in
			-- the same change can be a second rename.
			SELECT 1 FROM public.revisions r
			JOIN public.changesets c
				ON c.workspace_id = r.workspace_id AND c.id = r.changeset_id
			WHERE r.workspace_id = p_workspace_id AND r.file_id = ANY(v_here)
				AND NOT r.deleted AND starts_with(r.path, v_former || '/')
				AND c.actor_account_id = public.notesapp_current_account()
				AND c.device_id = p_device_id AND c.server_time >= v_first_left
				AND (c.server_time < v_last_left OR NOT EXISTS (
					SELECT 1 FROM public.revisions o
					WHERE o.workspace_id = r.workspace_id AND o.file_id = r.file_id
						AND o.server_time < v_last_left
				))
		) THEN
			UPDATE public.publications
			SET scope_path = p_folder, folder_since = clock_timestamp(), folder_empty = false
			WHERE workspace_id = p_workspace_id AND id = p_publication_id;
			RETURN;
		END IF;
	END IF;

	IF cardinality(p_arrived) > 0 AND v_here <@ p_arrived AND cardinality(p_arrived) > (
		SELECT count(DISTINCT s.file_id)
		FROM public.notesapp_note_stays(p_workspace_id, p_arrived, v_former, v_since) s
		WHERE s.left_at > v_since
	) AND (NOT v_empty OR EXISTS (
		-- A server without this rule does not clear `folder_empty`.
		SELECT 1 FROM public.revisions r
		JOIN public.files f
			ON f.workspace_id = r.workspace_id AND f.id = r.file_id AND f.kind = 'note'
		WHERE r.workspace_id = p_workspace_id AND r.server_time > v_since
			AND NOT r.deleted AND starts_with(r.path, v_former || '/')
			AND r.file_id <> ALL(p_arrived)
	)) THEN
		UPDATE public.publications SET folder_left_at = clock_timestamp()
		WHERE workspace_id = p_workspace_id AND id = p_publication_id;
	ELSIF v_empty THEN
		UPDATE public.publications SET folder_empty = false
		WHERE workspace_id = p_workspace_id AND id = p_publication_id;
	END IF;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_follow_folder(uuid, uuid, text, text, uuid[]) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_follow_folder(uuid, uuid, text, text, uuid[]) TO notesapp_app;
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
CREATE OR REPLACE FUNCTION public.notesapp_note_stays(p_workspace_id uuid, p_file_ids uuid[], p_folder text, p_after timestamp with time zone)
 RETURNS TABLE(file_id uuid, came_at timestamp with time zone, left_at timestamp with time zone, left_by uuid, left_with text, went_out boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
	SELECT s.file_id, s.came_at, s.left_at, s.left_by, s.left_with, NOT s.next_inside
	FROM (
		SELECT r.file_id, c.server_time AS came_at, i.inside,
			lead(c.server_time) OVER later AS left_at,
			lead(c.actor_account_id) OVER later AS left_by,
			lead(c.device_id) OVER later AS left_with,
			lead(i.inside) OVER later AS next_inside
		FROM unnest(p_file_ids) n(file_id)
		CROSS JOIN LATERAL (
			SELECT coalesce(max(b.server_time), '-infinity') AS at
			FROM public.revisions b
			WHERE b.workspace_id = p_workspace_id AND b.file_id = n.file_id
				AND b.server_time < p_after
		) start
		JOIN public.revisions r
			ON r.workspace_id = p_workspace_id AND r.file_id = n.file_id
			AND r.server_time >= start.at
		JOIN public.changesets c
			ON c.workspace_id = r.workspace_id AND c.id = r.changeset_id
		CROSS JOIN LATERAL (
			SELECT NOT r.deleted AND starts_with(r.path, p_folder || '/') AS inside
		) i
		WHERE NOT EXISTS (
			SELECT 1 FROM public.revision_parents e
			JOIN public.revisions n
				ON n.workspace_id = e.workspace_id AND n.id = e.child_id
			WHERE e.workspace_id = r.workspace_id AND e.parent_id = r.id
				AND n.changeset_id = r.changeset_id
		)
		WINDOW later AS (PARTITION BY r.file_id ORDER BY c.cursor)
	) s
	WHERE s.inside
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_note_stays(uuid, uuid[], text, timestamp with time zone) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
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
