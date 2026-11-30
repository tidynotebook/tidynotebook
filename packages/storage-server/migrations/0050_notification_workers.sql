CREATE UNIQUE INDEX "deliveries_token_idx" ON "notification_deliveries" USING btree ("claim_token") WHERE "notification_deliveries"."claim_token" is not null;
--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_state_check" CHECK ("notification_deliveries"."state" in ('pending','claimed','dispatching','retry','cancelled','stale','accepted','gone','refused'));
--> statement-breakpoint
UPDATE public.notification_channels SET enabled=false,revision=revision+1,disabled_reason='This channel type is unavailable.' WHERE enabled;
--> statement-breakpoint
DO $$
DECLARE existing pg_catalog.pg_roles%ROWTYPE;
BEGIN
  SELECT * INTO existing FROM pg_catalog.pg_roles WHERE rolname = 'notesapp_worker';
  IF NOT FOUND THEN
    CREATE ROLE notesapp_worker LOGIN NOINHERIT;
  ELSIF NOT existing.rolcanlogin OR EXISTS (SELECT FROM pg_catalog.pg_auth_members WHERE member=existing.oid) OR existing.rolsuper OR existing.rolbypassrls OR existing.rolreplication OR existing.rolcreatedb OR existing.rolcreaterole OR existing.rolinherit THEN
    RAISE EXCEPTION 'notesapp: the notification worker requires a restricted role';
  END IF;
  IF EXISTS (
    SELECT FROM pg_catalog.pg_auth_members m
      JOIN pg_catalog.pg_roles worker ON worker.oid=m.roleid
      JOIN pg_catalog.pg_roles grantee ON grantee.oid=m.member
      WHERE worker.rolname='notesapp_worker' AND
        (grantee.rolname<>current_user OR NOT m.admin_option OR m.inherit_option OR m.set_option)
  ) THEN
    RAISE EXCEPTION 'notesapp: the notification worker role has an unexpected member';
  END IF;
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO notesapp_worker',current_database());
END $$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO notesapp_worker;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_reminder_instant(local_day date, local_time text, zone text)
RETURNS timestamptz LANGUAGE plpgsql STABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
DECLARE wanted timestamp := local_day + local_time::time;
  approximate timestamptz := wanted AT TIME ZONE 'UTC';
  earlier timestamptz;
  later timestamptz;
  candidate timestamptz;
BEGIN
  -- The offsets on either side of a clock change yield both possible instants.
  earlier := approximate + (((approximate - interval '48 hours') AT TIME ZONE 'UTC') - ((approximate - interval '48 hours') AT TIME ZONE zone));
  later := approximate + (((approximate + interval '48 hours') AT TIME ZONE 'UTC') - ((approximate + interval '48 hours') AT TIME ZONE zone));
  SELECT min(i) INTO candidate FROM unnest(ARRAY[earlier,later]) i WHERE i AT TIME ZONE zone = wanted;
  IF candidate IS NOT NULL THEN RETURN candidate; END IF;
  SELECT min(i) INTO candidate FROM generate_series(least(earlier,later),greatest(earlier,later),interval '1 minute') AS i
    WHERE i AT TIME ZONE zone >= wanted;
  RETURN candidate;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_reminder_instant(date,text,text) FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_compute_task_schedule(space uuid, task_key uuid, keep_planned boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE item public.tasks%ROWTYPE; pref public.account_preferences%ROWTYPE;
BEGIN
  SELECT * INTO item FROM public.tasks WHERE workspace_id=space AND id=task_key FOR SHARE;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO pref FROM public.account_preferences WHERE account_id=item.assignee_id;
  WITH desired AS MATERIALIZED (
    SELECT r.id, CASE WHEN previous.state IN ('planned','stale') AND previous.recipient_id=item.assignee_id AND (keep_planned OR r.kind='absolute') THEN previous.instant
      WHEN r.kind='absolute' THEN public.notesapp_reminder_instant(r.local_date,r.local_time,pref.time_zone)
      ELSE public.notesapp_reminder_instant(item.due_date,item.due_time,pref.time_zone) -
        make_interval(mins => CASE WHEN r.kind='automatic' THEN pref.automatic_reminder_minutes ELSE r.minutes END) END AS instant
    FROM public.task_reminders r
    LEFT JOIN public.reminder_schedule previous ON (previous.workspace_id,previous.task_id,previous.reminder_id,previous.occurrence_id)=(space,task_key,r.id,item.occurrence_id)
    WHERE r.workspace_id=space AND r.task_id=task_key AND pref.time_zone IS NOT NULL
      AND item.state='open' AND item.trashed_at IS NULL
      AND (NOT r.spent OR (previous.state='planned' AND previous.recipient_id=item.assignee_id))
      AND (r.kind <> 'absolute' OR r.occurrence_id=item.occurrence_id)
      AND EXISTS (SELECT FROM public.memberships m WHERE m.workspace_id=space AND m.account_id=item.assignee_id)
  ), cancel_schedule AS (
    UPDATE public.reminder_schedule s SET state='cancelled'
    WHERE s.workspace_id=space AND s.task_id=task_key AND s.state IN ('pending','planned')
      AND (s.occurrence_id <> item.occurrence_id OR NOT EXISTS (SELECT FROM desired d WHERE d.id=s.reminder_id AND d.instant IS NOT NULL))
  )
  INSERT INTO public.reminder_schedule AS s (workspace_id,id,task_id,reminder_id,occurrence_id,recipient_id,instant,generation,preference_version,state)
    SELECT space,gen_random_uuid(),task_key,d.id,item.occurrence_id,item.assignee_id,d.instant,1,pref.task_preference_version,
      CASE WHEN d.instant < now()-interval '5 minutes' THEN 'stale' ELSE 'pending' END
    FROM desired d WHERE d.instant IS NOT NULL
  ON CONFLICT (workspace_id,task_id,reminder_id,occurrence_id) DO UPDATE SET
    preference_version=excluded.preference_version, recipient_id=excluded.recipient_id,
    instant=excluded.instant,
    generation=s.generation + CASE WHEN s.recipient_id <> excluded.recipient_id OR
      s.instant <> excluded.instant THEN 1 ELSE 0 END,
    state=CASE WHEN s.recipient_id <> excluded.recipient_id OR s.instant <> excluded.instant THEN excluded.state
      WHEN s.state='cancelled' AND excluded.state='stale' THEN 'stale'
      WHEN s.state='cancelled' AND excluded.instant <= now() THEN 'cancelled'
      WHEN s.state='cancelled' THEN 'pending' ELSE s.state END;
  UPDATE public.notification_deliveries d SET state='cancelled', claim_expiry=NULL, claim_token=NULL
    FROM public.reminder_schedule s WHERE s.workspace_id=space AND s.task_id=task_key AND
      d.workspace_id=space AND d.schedule_id=s.id AND (s.state='cancelled' OR d.generation<>s.generation)
      AND d.state IN ('pending','claimed','retry');
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_compute_task_schedule(uuid,uuid,boolean) FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_schedule_task_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM public.notesapp_compute_task_schedule(NEW.workspace_id,NEW.task_id,NOT (NEW.changed_fields ? 'due'));
  RETURN NULL;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schedule_task_event() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER schedule_task_event AFTER INSERT ON public.task_events FOR EACH ROW EXECUTE FUNCTION public.notesapp_schedule_task_event();
--> statement-breakpoint
INSERT INTO public.schedule_requests(id,account_id,preference_version)
  SELECT gen_random_uuid(),account_id,task_preference_version FROM public.account_preferences WHERE time_zone IS NOT NULL
  ON CONFLICT (account_id) DO NOTHING;
--> statement-breakpoint
CREATE FUNCTION public.compute_schedules() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE request public.schedule_requests%ROWTYPE; space uuid; task_key uuid; last_task uuid; processed integer := 0;
BEGIN
  SELECT * INTO request FROM public.schedule_requests ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN 0; END IF;
  IF request.task_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext(request.workspace_id::text)::bigint);
    PERFORM public.notesapp_compute_task_schedule(request.workspace_id,request.task_id,false);
    DELETE FROM public.schedule_requests WHERE id=request.id;
    RETURN 1;
  END IF;
  IF NOT EXISTS (SELECT FROM public.account_preferences p WHERE p.account_id=request.account_id AND p.task_preference_version=request.preference_version) THEN
    DELETE FROM public.schedule_requests WHERE id=request.id;
    RETURN 1;
  END IF;
  SELECT t.workspace_id INTO space FROM public.tasks t WHERE t.assignee_id=request.account_id
    AND (request.after_workspace IS NULL OR (t.workspace_id,t.id)>(request.after_workspace,request.after_task))
    ORDER BY t.workspace_id,t.id LIMIT 1;
  IF space IS NULL THEN
    DELETE FROM public.schedule_requests WHERE id=request.id;
    RETURN 1;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(space::text)::bigint);
  FOR task_key IN SELECT t.id FROM public.tasks t WHERE t.assignee_id=request.account_id AND t.workspace_id=space
    AND (request.after_workspace IS DISTINCT FROM space OR t.id>request.after_task)
    ORDER BY t.id LIMIT 64
  LOOP
    PERFORM public.notesapp_compute_task_schedule(space,task_key,true);
    last_task := task_key;
    processed := processed+1;
  END LOOP;
  IF last_task IS NOT NULL THEN
    UPDATE public.schedule_requests SET after_workspace=space,after_task=last_task WHERE id=request.id;
  END IF;
  RETURN processed;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.compute_schedules() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.compute_schedules() TO notesapp_worker;
--> statement-breakpoint
CREATE FUNCTION public.plan_due_schedules() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE scheduled public.reminder_schedule%ROWTYPE; processed integer := 0;
BEGIN
  FOR scheduled IN SELECT s.* FROM public.reminder_schedule s JOIN public.account_preferences p
    ON p.account_id=s.recipient_id AND p.task_preference_version=s.preference_version
    WHERE s.state='pending' AND s.instant<=now() ORDER BY s.instant,s.id LIMIT 64 FOR UPDATE OF s SKIP LOCKED FOR SHARE OF p SKIP LOCKED
  LOOP
    IF scheduled.instant < now()-interval '12 hours' THEN
      UPDATE public.reminder_schedule SET state='stale' WHERE workspace_id=scheduled.workspace_id AND id=scheduled.id;
    ELSE
      INSERT INTO public.notification_deliveries AS delivery
        (workspace_id,schedule_id,generation,channel_id,recipient_id,channel_revision,state,next_attempt)
      SELECT scheduled.workspace_id,scheduled.id,scheduled.generation,c.id,c.account_id,c.revision,'pending',now()
        FROM public.notification_channels c WHERE c.account_id=scheduled.recipient_id AND c.enabled
      ON CONFLICT (workspace_id,schedule_id,generation,channel_id) DO UPDATE SET
        state='pending', next_attempt=now(), channel_revision=excluded.channel_revision, attempt=0
        WHERE delivery.state='cancelled' AND delivery.attempt=0;
      UPDATE public.reminder_schedule SET state='planned' WHERE workspace_id=scheduled.workspace_id AND id=scheduled.id;
    END IF;
    processed := processed+1;
  END LOOP;
  RETURN processed;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.plan_due_schedules() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.plan_due_schedules() TO notesapp_worker;
--> statement-breakpoint
CREATE FUNCTION public.claim_deliveries() RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH candidate AS (
    SELECT workspace_id,schedule_id,generation,channel_id FROM public.notification_deliveries
      WHERE (state IN ('pending','retry') AND next_attempt<=now()) OR
        (state IN ('claimed','dispatching') AND claim_expiry<=now())
      ORDER BY next_attempt,workspace_id,schedule_id,generation,channel_id LIMIT 1 FOR UPDATE SKIP LOCKED
  )
  UPDATE public.notification_deliveries d SET state='claimed',claim_token=gen_random_uuid(),claim_expiry=now()+interval '60 seconds'
  FROM candidate c WHERE (d.workspace_id,d.schedule_id,d.generation,d.channel_id)=(c.workspace_id,c.schedule_id,c.generation,c.channel_id)
  RETURNING d.claim_token;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.claim_deliveries() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.claim_deliveries() TO notesapp_worker;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_deadline_label(due_day date, due_time text, zone text, reference_time timestamptz)
RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE WHEN due_day IS NULL THEN 'Task reminder' ELSE
    CASE WHEN due_day < today OR (due_time IS NOT NULL AND public.notesapp_reminder_instant(due_day,due_time,zone) < reference_time)
      THEN 'Overdue since ' ELSE 'Due ' END ||
    CASE WHEN due_day=today THEN 'today' WHEN due_day=today+1 THEN 'tomorrow' ELSE to_char(due_day,'Dy FMDD Mon') END ||
    CASE WHEN due_time IS NULL THEN '' ELSE ', ' || due_time END END
  FROM (SELECT (reference_time AT TIME ZONE zone)::date AS today) clock;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_deadline_label(date,text,text,timestamptz) FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION public.begin_dispatch(token uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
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
      'body',public.notesapp_deadline_label(item.due_date,item.due_time,pref.time_zone,now()),
      'url','/w/' || item.workspace_id || '/tasks/' ||
        CASE WHEN item.due_date IS NULL THEN 'inbox' WHEN item.due_date<=local_today THEN 'today' ELSE 'upcoming' END || '/' || item.id,
      'tag',item.id::text || ':' || item.occurrence_id::text,'priority',item.priority,'badge',badge));
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.begin_dispatch(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.begin_dispatch(uuid) TO notesapp_worker;
--> statement-breakpoint
CREATE FUNCTION public.record_delivery_result(token uuid,result text,after_seconds integer,reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE channel public.notification_channels%ROWTYPE; delivery public.notification_deliveries%ROWTYPE;
  expires timestamptz; retry_at timestamptz; next_state text;
  absolute_reminder public.task_reminders%ROWTYPE; item public.tasks%ROWTYPE; next_cursor bigint;
BEGIN
  IF result NOT IN ('accepted','retry','gone','refused') OR result IS NULL THEN RAISE EXCEPTION 'Unknown notification result'; END IF;
  IF result='accepted' THEN
    SELECT r.* INTO absolute_reminder FROM public.notification_deliveries d
      JOIN public.reminder_schedule s ON (s.workspace_id,s.id,s.generation)=(d.workspace_id,d.schedule_id,d.generation)
      JOIN public.task_reminders r ON (r.workspace_id,r.task_id,r.id)=(s.workspace_id,s.task_id,s.reminder_id)
      WHERE d.claim_token=token AND r.kind='absolute' AND NOT r.spent;
    IF FOUND THEN
      PERFORM pg_advisory_xact_lock(hashtext(absolute_reminder.workspace_id::text)::bigint);
      SELECT * INTO item FROM public.tasks t WHERE (t.workspace_id,t.id)=(absolute_reminder.workspace_id,absolute_reminder.task_id) FOR UPDATE;
    END IF;
  END IF;
  SELECT c.* INTO channel FROM public.notification_deliveries d
    JOIN public.notification_channels c ON (c.account_id,c.id)=(d.recipient_id,d.channel_id)
    WHERE d.claim_token=token FOR UPDATE OF c;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT d.* INTO delivery FROM public.notification_deliveries d
    WHERE d.claim_token=token AND d.state='dispatching' AND d.channel_revision=channel.revision FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  next_state := result;
  IF result='retry' THEN
    SELECT s.instant+interval '12 hours' INTO expires FROM public.reminder_schedule s
      WHERE s.workspace_id=delivery.workspace_id AND s.id=delivery.schedule_id AND s.generation=delivery.generation AND s.state='planned';
    retry_at := now()+make_interval(secs => greatest(1,coalesce(after_seconds,CASE delivery.attempt WHEN 1 THEN 30 WHEN 2 THEN 120 WHEN 3 THEN 600 ELSE 1800 END)));
    IF expires IS NULL OR retry_at>expires THEN next_state:='stale'; END IF;
  END IF;
  UPDATE public.notification_deliveries SET state=next_state,next_attempt=coalesce(retry_at,next_attempt),claim_token=NULL,claim_expiry=NULL WHERE claim_token=token;
  UPDATE public.notification_channels SET last_success=CASE WHEN result='accepted' THEN now() ELSE last_success END,
    failure_count=CASE WHEN result='accepted' THEN 0 ELSE failure_count+1 END,
    enabled=CASE WHEN result='gone' THEN false ELSE enabled END,
    revision=CASE WHEN result='gone' THEN revision+1 ELSE revision END,
    disabled_reason=CASE WHEN result='gone' THEN coalesce(nullif(left(reason,250),''),'This channel is unavailable.') ELSE disabled_reason END
    WHERE account_id=channel.account_id AND id=channel.id AND revision=delivery.channel_revision;
  IF item.id IS NOT NULL THEN
    UPDATE public.task_reminders r SET spent=true WHERE (r.workspace_id,r.task_id,r.id)=(item.workspace_id,item.id,absolute_reminder.id)
      AND NOT r.spent AND EXISTS (SELECT FROM public.reminder_schedule s WHERE s.workspace_id=item.workspace_id AND s.id=delivery.schedule_id AND s.generation=delivery.generation);
    IF FOUND THEN
      UPDATE public.tasks SET revision=revision+1 WHERE workspace_id=item.workspace_id AND id=item.id RETURNING * INTO item;
      INSERT INTO public.task_events (workspace_id,task_id,revision,account_id,command,changed_fields)
        VALUES(item.workspace_id,item.id,item.revision,delivery.recipient_id,'spendReminder','["reminders"]');
      UPDATE public.workspace_cursors SET last_cursor=last_cursor+1 WHERE workspace_id=item.workspace_id RETURNING last_cursor INTO STRICT next_cursor;
      INSERT INTO public.sync_changes(workspace_id,cursor,entity_kind,entity_id,visible_to_version_one,payload)
        VALUES(item.workspace_id,next_cursor,'task',item.id,false,jsonb_build_object('kind','task','task',public.notesapp_task_value(item)));
    END IF;
  END IF;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.record_delivery_result(uuid,text,integer,text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.record_delivery_result(uuid,text,integer,text) TO notesapp_worker;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_cancel_channel_deliveries() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' OR NEW.revision<>OLD.revision OR NOT NEW.enabled THEN
    UPDATE public.notification_deliveries SET state='cancelled',claim_token=NULL,claim_expiry=NULL
      WHERE channel_id=OLD.id AND recipient_id=OLD.account_id AND state IN ('pending','claimed','retry');
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_cancel_channel_deliveries() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER cancel_channel_deliveries AFTER UPDATE OR DELETE ON public.notification_channels
  FOR EACH ROW EXECUTE FUNCTION public.notesapp_cancel_channel_deliveries();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 51; $$;
