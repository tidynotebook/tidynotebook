ALTER TABLE "accounts" ADD COLUMN "plan_limits" jsonb;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_account_plan_limits(p_account uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT a.plan_limits FROM public.accounts a WHERE a.id = p_account
    AND (p_account = public.notesapp_current_account()
      OR public.notesapp_is_administrator() OR public.notesapp_is_operator())
$$;
REVOKE ALL ON FUNCTION public.notesapp_account_plan_limits(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_account_plan_limits(uuid) TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_set_account_controls(
  p_account uuid, p_revision bigint, p_standing public.account_standing, p_removal_at timestamptz,
  p_limit bigint, p_text bigint, p_transfer bigint, p_download bigint, p_teams boolean,
  p_collaboration boolean, p_member_limit integer, p_plan_limits jsonb
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE outcome text;
BEGIN
  outcome := public.notesapp_set_account_controls(p_account, p_revision, p_standing,
    p_removal_at, p_limit, p_text, p_transfer, p_download, p_teams, p_collaboration, p_member_limit);
  IF outcome = 'written' THEN
    UPDATE public.accounts SET plan_limits = p_plan_limits
      WHERE id = p_account AND plan_limits IS DISTINCT FROM p_plan_limits;
  END IF;
  RETURN outcome;
END $$;
REVOKE ALL ON FUNCTION public.notesapp_set_account_controls(uuid, bigint, public.account_standing, timestamptz, bigint, bigint, bigint, bigint, boolean, boolean, integer, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_set_account_controls(uuid, bigint, public.account_standing, timestamptz, bigint, bigint, bigint, bigint, boolean, boolean, integer, jsonb) TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_register_account(
  p_auth_user_id text, p_ground text, p_token_digest text,
  p_account uuid, p_workspace uuid, p_workspace_name text, p_limit bigint,
  p_standing public.account_standing, p_remove_after bigint, p_trial bigint,
  p_text bigint, p_transfer bigint, p_download bigint,
  p_teams boolean, p_collaboration boolean, p_plan_limits jsonb
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE registered uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('notesapp:registration:' || p_auth_user_id)::bigint);
  SELECT account_id INTO registered FROM public.account_identities WHERE auth_user_id = p_auth_user_id;
  IF registered IS NOT NULL THEN RETURN registered; END IF;
  registered := public.notesapp_register_account(p_auth_user_id, p_ground, p_token_digest,
    p_account, p_workspace, p_workspace_name, p_limit, p_standing, p_remove_after, p_trial,
    p_text, p_transfer, p_download, p_teams, p_collaboration);
  IF registered IS NOT NULL AND p_plan_limits IS NOT NULL THEN
    UPDATE public.accounts SET plan_limits = p_plan_limits
      WHERE id = registered AND installation_role = 'member';
  END IF;
  RETURN registered;
END $$;
REVOKE ALL ON FUNCTION public.notesapp_register_account(text, text, text, uuid, uuid, text, bigint, public.account_standing, bigint, bigint, bigint, bigint, bigint, boolean, boolean, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_register_account(text, text, text, uuid, uuid, text, bigint, public.account_standing, bigint, bigint, bigint, bigint, bigint, boolean, boolean, jsonb) TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_workspace_live_collaboration(p_workspace uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT a.plan_limits IS NULL OR a.collaboration
    FROM public.accounts a
    WHERE a.id = public.notesapp_workspace_owner(p_workspace)
      AND public.notesapp_is_member(p_workspace)
$$;
REVOKE ALL ON FUNCTION public.notesapp_workspace_live_collaboration(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_workspace_live_collaboration(uuid) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_member_role(p_workspace_id uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT CASE WHEN m.role <> 'owner' AND NOT public.notesapp_workspace_live_collaboration(p_workspace_id)
    THEN 'viewer' ELSE m.role::text END
  FROM public.memberships m
  WHERE m.workspace_id = p_workspace_id AND m.account_id = public.notesapp_current_account()
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_bind_note_client(p_workspace uuid, p_file uuid, p_epoch integer, p_client bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  caller uuid := public.notesapp_current_account();
  caller_role text;
  binding public.note_client_bindings%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace::text)::bigint);
  caller_role := public.notesapp_member_role(p_workspace);
  IF caller_role IS NULL OR NOT public.notesapp_workspace_live_collaboration(p_workspace) OR NOT EXISTS (
    SELECT 1 FROM public.note_documents d JOIN public.files f
    ON f.workspace_id = d.workspace_id AND f.id = d.file_id
    WHERE d.workspace_id = p_workspace AND d.file_id = p_file AND d.epoch = p_epoch AND NOT f.deleted
  ) THEN RETURN false; END IF;
  INSERT INTO public.note_client_bindings (workspace_id, file_id, epoch, client_id, account_id, can_write)
    VALUES (p_workspace, p_file, p_epoch, p_client, caller, caller_role <> 'viewer' AND public.notesapp_workspace_writable(p_workspace))
    ON CONFLICT (workspace_id, file_id, epoch, client_id) DO UPDATE
    SET can_write = true
    WHERE public.note_client_bindings.account_id = caller
      AND NOT public.note_client_bindings.can_write AND excluded.can_write;
  SELECT * INTO binding FROM public.note_client_bindings
    WHERE workspace_id = p_workspace AND file_id = p_file AND epoch = p_epoch AND client_id = p_client;
  RETURN binding.account_id = caller;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_change_workspace_member(p_workspace uuid, p_member uuid, p_role text, p_leave boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  caller uuid := public.notesapp_current_account();
  caller_role text;
  target_role text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace::text)::bigint);
  caller_role := public.notesapp_member_role(p_workspace);
  IF p_leave IS NULL OR caller_role IS NULL OR (p_leave AND (caller <> p_member OR p_role IS NOT NULL))
    OR (NOT p_leave AND (caller_role NOT IN ('owner', 'admin') OR (p_role IS NULL AND caller = p_member))) THEN
    RETURN 'forbidden';
  END IF;
  PERFORM public.notesapp_require_writable(p_workspace);
  PERFORM public.notesapp_lock_account(p_member);
  SELECT m.role::text INTO target_role FROM public.memberships m
    WHERE m.workspace_id = p_workspace AND m.account_id = p_member;
  IF target_role IS NULL THEN RETURN 'not_found'; END IF;
  IF target_role = 'owner' THEN RETURN 'forbidden'; END IF;
  IF p_role IS NOT NULL THEN
    IF NOT public.notesapp_workspace_live_collaboration(p_workspace) THEN RETURN 'forbidden'; END IF;
    IF p_role NOT IN ('admin', 'editor', 'viewer') THEN RETURN 'forbidden'; END IF;
    IF target_role <> p_role THEN
      UPDATE public.memberships SET role = p_role::public.membership_role
        WHERE workspace_id = p_workspace AND account_id = p_member;
      PERFORM public.notesapp_membership_changed(p_workspace, p_member, false);
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.memberships
      WHERE account_id = p_member AND workspace_id <> p_workspace) THEN
      IF p_leave THEN RETURN 'last_workspace'; END IF;
      PERFORM public.notesapp_new_personal_workspace(p_member, gen_random_uuid(), 'Personal');
    END IF;
    DELETE FROM public.memberships WHERE workspace_id = p_workspace AND account_id = p_member;
    PERFORM public.notesapp_membership_changed(p_workspace, p_member, true);
  END IF;
  RETURN 'ok';
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_notify_account_changed()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  changed uuid;
BEGIN
  FOR changed IN
    WITH controls AS (
      SELECT n.id, (n.collaboration IS DISTINCT FROM o.collaboration OR
        n.member_limit IS DISTINCT FROM o.member_limit OR
        n.plan_limits IS DISTINCT FROM o.plan_limits) AS collaboration_changed
      FROM new_rows n JOIN old_rows o ON o.id = n.id
      WHERE n.state IS DISTINCT FROM o.state
        OR n.removed_at IS DISTINCT FROM o.removed_at
        OR n.controls_revision IS DISTINCT FROM o.controls_revision
        OR n.collaboration IS DISTINCT FROM o.collaboration
        OR n.member_limit IS DISTINCT FROM o.member_limit
        OR n.plan_limits IS DISTINCT FROM o.plan_limits
    ), workspaces AS (
      SELECT m.workspace_id FROM public.memberships m JOIN controls c ON c.id = m.account_id
      WHERE m.role = 'owner' AND c.collaboration_changed
    )
    SELECT id FROM controls
    UNION
    SELECT m.account_id FROM public.memberships m JOIN workspaces w ON w.workspace_id = m.workspace_id
      WHERE m.role <> 'owner'
    UNION
    SELECT ai.account_id FROM public.workspace_invitations i
      JOIN workspaces w ON w.workspace_id = i.workspace_id
      JOIN public.auth_user u ON lower(btrim(u.email)) = i.email
      JOIN public.account_identities ai ON ai.auth_user_id = u.id
      WHERE i.status = 'pending' AND i.expires_at > now() AND u.email_verified
    ORDER BY 1
  LOOP
    PERFORM pg_notify('notesapp_sync', 'a:' || changed::text);
  END LOOP;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_create_workspace(
		p_workspace_id uuid,
		p_name text)
	RETURNS void
	LANGUAGE plpgsql
	SECURITY DEFINER
	SET search_path = pg_catalog, public
	AS $$
	DECLARE
		creator uuid := public.notesapp_current_account();
		owned_limit integer;
	BEGIN
		IF creator IS NULL THEN
			RAISE EXCEPTION 'notesapp: the transaction has no account identity'
				USING ERRCODE = '42501';
		END IF;
		IF NOT public.notesapp_account_writable(creator) THEN
			RAISE EXCEPTION 'notesapp: the account is locked'
				USING ERRCODE = 'NA004';
		END IF;
		PERFORM public.notesapp_lock_account(creator);
		SELECT (plan_limits ->> 'ownedWorkspaces')::integer INTO owned_limit
			FROM public.accounts WHERE id = creator;
		IF owned_limit IS NOT NULL AND
			(SELECT count(*) FROM public.memberships WHERE account_id = creator AND role = 'owner') >= owned_limit THEN
			RAISE EXCEPTION 'notesapp: workspace count limit' USING ERRCODE = 'NA007';
		END IF;
		INSERT INTO public.workspaces (id, name, personal)
			VALUES (p_workspace_id, p_name, false);
		INSERT INTO public.workspace_usage (workspace_id, bytes_used)
			VALUES (p_workspace_id, 0);
		INSERT INTO public.workspace_cursors (workspace_id, last_cursor)
			VALUES (p_workspace_id, 0);
		INSERT INTO public.memberships (workspace_id, account_id, role)
			VALUES (p_workspace_id, creator, 'owner');
	END
	$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_guard_publication_plan()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE allowed boolean;
BEGIN
  SELECT (a.plan_limits ->> 'publishing')::boolean INTO allowed
    FROM public.accounts a WHERE a.id = public.notesapp_workspace_owner(NEW.workspace_id)
    FOR SHARE;
  IF allowed IS FALSE THEN
    RAISE EXCEPTION 'notesapp: publishing is unavailable' USING ERRCODE = 'NA008';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.notesapp_guard_publication_plan() FROM PUBLIC;
CREATE TRIGGER publications_plan_guard BEFORE INSERT ON public.publications
FOR EACH ROW EXECUTE FUNCTION public.notesapp_guard_publication_plan();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_publication_by_token(p_token_digest text)
	RETURNS TABLE (
		publication_id uuid,
		workspace_id uuid,
		owner_account_id uuid,
		scope_kind text,
		scope_file_id uuid,
		scope_path text,
		password_protected boolean,
		created_at timestamptz,
		expires_at timestamptz,
		revoked_at timestamptz
	)
	LANGUAGE plpgsql
	STABLE
	SECURITY DEFINER
	SET search_path = pg_catalog, public
	AS $$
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
			AND public.notesapp_effective_standing(a) = 'active'
			AND (a.plan_limits ->> 'publishing')::boolean IS DISTINCT FROM false;
	END;
	$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_guard_reminder_channel_plan()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE allowed boolean;
BEGIN
  IF NEW.kind = 'webpush' THEN RETURN NEW; END IF;
  SELECT (a.plan_limits ->> 'externalReminders')::boolean INTO allowed
    FROM public.accounts a WHERE a.id = NEW.account_id FOR SHARE;
  IF allowed IS FALSE AND (TG_OP = 'INSERT' OR
      (NEW.enabled AND NOT OLD.enabled) OR
      NEW.kind IS DISTINCT FROM OLD.kind OR
      NEW.public_config IS DISTINCT FROM OLD.public_config OR
      NEW.sealed_config IS DISTINCT FROM OLD.sealed_config)
  THEN
    RAISE EXCEPTION 'notesapp: external reminders are unavailable' USING ERRCODE = 'NA009';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.notesapp_guard_reminder_channel_plan() FROM PUBLIC;
CREATE TRIGGER notification_channels_plan_guard BEFORE INSERT OR UPDATE ON public.notification_channels
FOR EACH ROW EXECUTE FUNCTION public.notesapp_guard_reminder_channel_plan();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_begin_dispatch(token uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE item public.tasks%ROWTYPE; delivery public.notification_deliveries%ROWTYPE;
  schedule public.reminder_schedule%ROWTYPE; channel public.notification_channels%ROWTYPE;
  pref public.account_preferences%ROWTYPE; badge integer; local_today date;
BEGIN
  SELECT t.* INTO item FROM public.notification_deliveries d
    JOIN public.reminder_schedule s ON (s.workspace_id,s.id)=(d.workspace_id,d.schedule_id)
    JOIN public.tasks t ON (t.workspace_id,t.id)=(s.workspace_id,s.task_id)
    WHERE d.claim_token=token FOR SHARE OF t;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT c.* INTO channel FROM public.notification_deliveries d
    JOIN public.notification_channels c ON (c.account_id,c.id)=(d.recipient_id,d.channel_id)
    WHERE d.claim_token=token FOR SHARE OF c;
  SELECT d.* INTO delivery FROM public.notification_deliveries d
    WHERE d.claim_token=token AND d.state='claimed' AND d.claim_expiry>now() FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO schedule FROM public.reminder_schedule s WHERE s.workspace_id=delivery.workspace_id AND s.id=delivery.schedule_id;
  SELECT * INTO pref FROM public.account_preferences p WHERE p.account_id=delivery.recipient_id FOR SHARE SKIP LOCKED;
  IF item.state <> 'open' OR item.trashed_at IS NOT NULL OR item.assignee_id IS DISTINCT FROM delivery.recipient_id
    OR item.occurrence_id IS DISTINCT FROM schedule.occurrence_id OR schedule.generation <> delivery.generation
    OR schedule.state <> 'planned' OR schedule.recipient_id <> delivery.recipient_id
    OR schedule.instant < now()-interval '12 hours' OR channel.enabled IS DISTINCT FROM true
    OR channel.revision IS DISTINCT FROM delivery.channel_revision
    OR (channel.kind <> 'webpush' AND
      (SELECT (a.plan_limits ->> 'externalReminders')::boolean FROM public.accounts a
        WHERE a.id = delivery.recipient_id) IS FALSE)
    OR NOT EXISTS (SELECT FROM public.memberships m WHERE m.workspace_id=item.workspace_id AND m.account_id=delivery.recipient_id)
  THEN
    UPDATE public.notification_deliveries SET state='cancelled',claim_token=NULL,claim_expiry=NULL WHERE claim_token=token;
    RETURN NULL;
  END IF;
  IF schedule.preference_version IS DISTINCT FROM pref.task_preference_version THEN
    UPDATE public.notification_deliveries SET state='retry',next_attempt=now()+interval '30 seconds',claim_token=NULL,claim_expiry=NULL WHERE claim_token=token;
    RETURN NULL;
  END IF;
  local_today := (now() AT TIME ZONE pref.time_zone)::date;
  SELECT count(*) INTO badge FROM public.tasks t
    JOIN public.memberships m ON (m.workspace_id,m.account_id)=(t.workspace_id,t.assignee_id)
    WHERE t.assignee_id=delivery.recipient_id AND t.state='open' AND t.trashed_at IS NULL AND t.due_date<=local_today;
  UPDATE public.notification_deliveries SET state='dispatching',attempt=attempt+1 WHERE claim_token=token;
  RETURN jsonb_build_object('kind',channel.kind,'publicConfig',channel.public_config,'sealedConfig',channel.sealed_config,
    'message',jsonb_build_object('title',CASE WHEN channel.show_task_name THEN item.title ELSE 'Reminder' END,
      'body',public.notesapp_deadline_label(item.due_date,item.due_time,pref.time_zone,schedule.instant),
      'url','/w/' || item.workspace_id || '/tasks/' ||
        CASE WHEN item.due_date IS NULL THEN 'inbox' WHEN item.due_date<=local_today THEN 'today' ELSE 'upcoming' END || '/' || item.id,
      'timestamp',floor(extract(epoch from schedule.instant)*1000)::bigint,'tag',item.id::text || ':' || item.occurrence_id::text,'priority',item.priority,'badge',badge));
END $$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_guard_task_assignment_plan()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.assignee_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id)
    AND NEW.assignee_id <> public.notesapp_workspace_owner(NEW.workspace_id)
    AND NOT public.notesapp_workspace_live_collaboration(NEW.workspace_id)
  THEN
    RAISE EXCEPTION 'notesapp: workspace assignments are unavailable' USING ERRCODE = 'NA010';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.notesapp_guard_task_assignment_plan() FROM PUBLIC;
CREATE TRIGGER tasks_assignment_plan_guard BEFORE INSERT OR UPDATE OF assignee_id ON public.tasks
FOR EACH ROW EXECUTE FUNCTION public.notesapp_guard_task_assignment_plan();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 60; $$;
