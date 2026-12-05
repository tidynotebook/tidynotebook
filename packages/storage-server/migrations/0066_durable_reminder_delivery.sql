ALTER TABLE "notification_deliveries" DROP CONSTRAINT "notification_deliveries_state_check";--> statement-breakpoint
ALTER TABLE "notification_attempts" ADD COLUMN "failure_kind" text;--> statement-breakpoint
ALTER TABLE "notification_attempts" ADD COLUMN "receipt_retry" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_channels" ADD COLUMN "receipt_revision" integer;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD COLUMN "outcome_reason" text;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD COLUMN "finished_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD COLUMN "receipt_id" uuid;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD COLUMN "received_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD COLUMN "receipt_monitored" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD COLUMN "provider_accepted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD COLUMN "receipt_retry_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD COLUMN "receipt_retried_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD COLUMN "legacy_web_push_tag" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- A worker can already have a payload with the old tag when the migration runs.
UPDATE public.notification_deliveries d SET legacy_web_push_tag=true
  FROM public.notification_channels c WHERE (c.account_id,c.id)=(d.recipient_id,d.channel_id)
  AND c.kind='webpush' AND d.attempt>0 AND d.state IN ('pending','claimed','dispatching','retry');--> statement-breakpoint
ALTER TABLE "reminder_schedule" ADD COLUMN "outcome_reason" text;--> statement-breakpoint
ALTER TABLE "reminder_schedule" ADD COLUMN "finished_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "schedule_requests" ADD COLUMN "requested_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "deliveries_receipt_idx" ON "notification_deliveries" USING btree ("receipt_id") WHERE "notification_deliveries"."receipt_id" is not null;--> statement-breakpoint
CREATE INDEX "deliveries_finished_idx" ON "notification_deliveries" USING btree ("finished_at") WHERE "notification_deliveries"."finished_at" is not null;--> statement-breakpoint
CREATE INDEX "deliveries_receipt_retry_idx" ON "notification_deliveries" USING btree ("receipt_retry_at") WHERE "notification_deliveries"."receipt_retry_at" is not null;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_state_check" CHECK ("notification_deliveries"."state" in ('pending','claimed','dispatching','retry','cancelled','stale','accepted','gone','refused','dead_letter'));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_request_account_schedules() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.task_preference_version = 0 THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND NEW.task_preference_version = OLD.task_preference_version THEN RETURN NULL; END IF;
  INSERT INTO public.schedule_requests (id, account_id, preference_version)
  VALUES (gen_random_uuid(), NEW.account_id, NEW.task_preference_version)
  ON CONFLICT (account_id) DO UPDATE SET preference_version = excluded.preference_version,
    requested_at = excluded.requested_at, after_workspace = NULL, after_task = NULL;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_compute_task_schedule(space uuid, task_key uuid, keep_planned boolean, requested_at timestamptz)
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
    UPDATE public.reminder_schedule s SET state='cancelled', outcome_reason='occurrence_changed', finished_at=now()
    WHERE s.workspace_id=space AND s.task_id=task_key AND s.state IN ('pending','planned')
      AND (s.occurrence_id <> item.occurrence_id OR NOT EXISTS (SELECT FROM desired d WHERE d.id=s.reminder_id AND d.instant IS NOT NULL))
  )
  INSERT INTO public.reminder_schedule AS s (workspace_id,id,task_id,reminder_id,occurrence_id,recipient_id,instant,generation,preference_version,state,outcome_reason,finished_at)
    SELECT space,gen_random_uuid(),task_key,d.id,item.occurrence_id,item.assignee_id,d.instant,1,pref.task_preference_version,
      CASE WHEN d.instant < requested_at-interval '5 minutes' THEN 'stale' ELSE 'pending' END,
      CASE WHEN d.instant < requested_at-interval '5 minutes' THEN 'past_at_schedule' END,
      CASE WHEN d.instant < requested_at-interval '5 minutes' THEN now() END
    FROM desired d WHERE d.instant IS NOT NULL
  ON CONFLICT (workspace_id,task_id,reminder_id,occurrence_id) DO UPDATE SET
    preference_version=excluded.preference_version, recipient_id=excluded.recipient_id,
    instant=excluded.instant,
    generation=s.generation + CASE WHEN s.recipient_id <> excluded.recipient_id OR
      s.instant <> excluded.instant THEN 1 ELSE 0 END,
    outcome_reason=CASE WHEN s.recipient_id <> excluded.recipient_id OR s.instant <> excluded.instant
      OR (s.state='cancelled' AND (excluded.state='stale' OR excluded.instant>now())) THEN excluded.outcome_reason
      ELSE s.outcome_reason END,
    finished_at=CASE WHEN s.recipient_id <> excluded.recipient_id OR s.instant <> excluded.instant
      OR (s.state='cancelled' AND (excluded.state='stale' OR excluded.instant>now())) THEN excluded.finished_at
      ELSE s.finished_at END,
    state=CASE WHEN s.recipient_id <> excluded.recipient_id OR s.instant <> excluded.instant THEN excluded.state
      WHEN s.state='cancelled' AND excluded.state='stale' THEN 'stale'
      WHEN s.state='cancelled' AND excluded.instant <= now() THEN 'cancelled'
      WHEN s.state='cancelled' THEN 'pending' ELSE s.state END;
  UPDATE public.notification_deliveries d
    SET state=CASE WHEN d.provider_accepted_at IS NULL THEN 'cancelled' ELSE 'accepted' END,
      outcome_reason='occurrence_changed',finished_at=coalesce(d.finished_at,now()),
      claim_expiry=NULL,claim_token=NULL,receipt_retry_at=NULL
    FROM public.reminder_schedule s WHERE s.workspace_id=space AND s.task_id=task_key AND
      d.workspace_id=space AND d.schedule_id=s.id AND (s.state='cancelled' OR d.generation<>s.generation)
      AND (d.state IN ('pending','claimed','retry') OR (d.state='accepted' AND d.receipt_retry_at IS NOT NULL));
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_compute_task_schedule(uuid,uuid,boolean,timestamptz) FROM PUBLIC;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_compute_task_schedule(space uuid, task_key uuid, keep_planned boolean)
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
  SELECT public.notesapp_compute_task_schedule(space,task_key,keep_planned,now());
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.compute_schedules() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE request public.schedule_requests%ROWTYPE; space uuid; task_key uuid; last_task uuid; processed integer := 0;
BEGIN
  SELECT * INTO request FROM public.schedule_requests ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN 0; END IF;
  IF request.task_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext(request.workspace_id::text)::bigint);
    PERFORM public.notesapp_compute_task_schedule(request.workspace_id,request.task_id,false,request.requested_at);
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
    PERFORM public.notesapp_compute_task_schedule(space,task_key,true,request.requested_at);
    last_task := task_key;
    processed := processed+1;
  END LOOP;
  IF last_task IS NOT NULL THEN
    UPDATE public.schedule_requests SET after_workspace=space,after_task=last_task WHERE id=request.id;
  END IF;
  RETURN processed;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_plan_due_schedules() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE scheduled public.reminder_schedule%ROWTYPE; processed integer := 0; planned boolean;
BEGIN
  FOR scheduled IN SELECT s.* FROM public.reminder_schedule s JOIN public.account_preferences p
    ON p.account_id=s.recipient_id AND p.task_preference_version=s.preference_version
    WHERE s.state='pending' AND s.instant<=now() ORDER BY s.instant,s.id LIMIT 64 FOR UPDATE OF s SKIP LOCKED FOR SHARE OF p SKIP LOCKED
  LOOP
    IF scheduled.instant < now()-interval '12 hours' THEN
      UPDATE public.reminder_schedule SET state='stale',outcome_reason='missed_window',finished_at=now() WHERE workspace_id=scheduled.workspace_id AND id=scheduled.id;
    ELSE
      INSERT INTO public.notification_deliveries AS delivery
        (workspace_id,schedule_id,generation,channel_id,recipient_id,channel_revision,state,next_attempt)
      SELECT scheduled.workspace_id,scheduled.id,scheduled.generation,c.id,c.account_id,c.revision,'pending',scheduled.instant
        FROM public.notification_channels c JOIN public.accounts a ON a.id=c.account_id
        WHERE c.account_id=scheduled.recipient_id AND c.enabled
          AND (c.kind='webpush' OR (a.plan_limits->>'externalReminders')::boolean IS DISTINCT FROM false)
      ON CONFLICT (workspace_id,schedule_id,generation,channel_id) DO UPDATE SET
        state='pending', next_attempt=excluded.next_attempt, channel_revision=excluded.channel_revision,
        outcome_reason=NULL,finished_at=NULL
        WHERE delivery.state='cancelled' AND delivery.attempt=0;
      SELECT EXISTS(SELECT FROM public.notification_deliveries d
        WHERE (d.workspace_id,d.schedule_id,d.generation)=(scheduled.workspace_id,scheduled.id,scheduled.generation))
        INTO planned;
      UPDATE public.reminder_schedule SET state=CASE WHEN planned THEN 'planned' ELSE 'stale' END,
        outcome_reason=CASE WHEN NOT planned THEN 'no_eligible_channels' END,
        finished_at=CASE WHEN NOT planned THEN now() END
      WHERE workspace_id=scheduled.workspace_id AND id=scheduled.id;
    END IF;
    processed := processed+1;
  END LOOP;
  RETURN processed;
END $$;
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
    WHERE d.claim_token=token AND d.state='claimed' AND d.claim_expiry>clock_timestamp() FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO schedule FROM public.reminder_schedule s WHERE s.workspace_id=delivery.workspace_id AND s.id=delivery.schedule_id;
  SELECT * INTO pref FROM public.account_preferences p WHERE p.account_id=delivery.recipient_id FOR SHARE SKIP LOCKED;
  IF delivery.provider_accepted_at IS NOT NULL AND delivery.received_at IS NOT NULL THEN
    UPDATE public.notification_deliveries SET state='accepted',claim_token=NULL,claim_expiry=NULL,receipt_retry_at=NULL
    WHERE claim_token=token;
    RETURN NULL;
  END IF;
  IF item.state <> 'open' OR item.trashed_at IS NOT NULL OR item.assignee_id IS DISTINCT FROM delivery.recipient_id
    OR item.occurrence_id IS DISTINCT FROM schedule.occurrence_id OR schedule.generation <> delivery.generation
    OR schedule.state <> 'planned' OR schedule.recipient_id <> delivery.recipient_id
    OR channel.enabled IS DISTINCT FROM true
    OR channel.revision IS DISTINCT FROM delivery.channel_revision
    OR (channel.kind <> 'webpush' AND
      (SELECT (a.plan_limits ->> 'externalReminders')::boolean FROM public.accounts a
        WHERE a.id = delivery.recipient_id) IS FALSE)
    OR NOT EXISTS (SELECT FROM public.memberships m WHERE m.workspace_id=item.workspace_id AND m.account_id=delivery.recipient_id)
  THEN
    UPDATE public.notification_deliveries
    SET state=CASE WHEN provider_accepted_at IS NULL THEN 'cancelled' ELSE 'accepted' END,
      outcome_reason='invalidated',finished_at=coalesce(finished_at,clock_timestamp()),
      claim_token=NULL,claim_expiry=NULL,receipt_retry_at=NULL
    WHERE claim_token=token;
    RETURN NULL;
  END IF;
  IF schedule.instant < clock_timestamp()-interval '12 hours' THEN
    UPDATE public.notification_deliveries
      SET state=CASE WHEN provider_accepted_at IS NULL THEN 'dead_letter' ELSE 'accepted' END,
        outcome_reason='missed_window',finished_at=coalesce(finished_at,clock_timestamp()),
        claim_token=NULL,claim_expiry=NULL,receipt_retry_at=NULL
      WHERE claim_token=token;
    RETURN NULL;
  END IF;
  IF schedule.preference_version IS DISTINCT FROM pref.task_preference_version THEN
    UPDATE public.notification_deliveries
    SET state=CASE WHEN provider_accepted_at IS NULL THEN 'retry' ELSE 'accepted' END,
      outcome_reason='preferences_pending',next_attempt=now()+interval '30 seconds',
      receipt_retry_at=CASE WHEN provider_accepted_at IS NOT NULL THEN now()+interval '30 seconds' END,
      claim_token=NULL,claim_expiry=NULL
    WHERE claim_token=token;
    RETURN NULL;
  END IF;
  local_today := (now() AT TIME ZONE pref.time_zone)::date;
  SELECT count(*) INTO badge FROM public.tasks t
    JOIN public.memberships m ON (m.workspace_id,m.account_id)=(t.workspace_id,t.assignee_id)
    WHERE t.assignee_id=delivery.recipient_id AND t.state='open' AND t.trashed_at IS NULL AND t.due_date<=local_today;
  IF delivery.provider_accepted_at IS NULL THEN
    UPDATE public.notification_deliveries SET state='dispatching',attempt=attempt+1,
      claim_expiry=clock_timestamp()+interval '60 seconds',outcome_reason=NULL,
      receipt_id=CASE WHEN channel.kind='webpush' THEN coalesce(receipt_id,gen_random_uuid()) END
    WHERE claim_token=token;
  END IF;
  RETURN jsonb_build_object('kind',channel.kind,'publicConfig',channel.public_config,'sealedConfig',channel.sealed_config,
    'message',jsonb_build_object('title',CASE WHEN channel.show_task_name THEN item.title ELSE 'Reminder' END,
      'body',public.notesapp_deadline_label(item.due_date,item.due_time,pref.time_zone,schedule.instant),
      'url','/w/' || item.workspace_id || '/tasks/' ||
        CASE WHEN item.due_date IS NULL THEN 'inbox' WHEN item.due_date<=local_today THEN 'today' ELSE 'upcoming' END || '/' || item.id,
      'timestamp',floor(extract(epoch from schedule.instant)*1000)::bigint,'tag',
      CASE WHEN channel.kind='webpush' AND NOT delivery.legacy_web_push_tag THEN
        left(translate(encode(sha256(convert_to(delivery.schedule_id::text || '_' ||
          delivery.generation::text || '_' || delivery.channel_id::text,'UTF8')),'base64'),'+/','-_'),32)
      ELSE item.id::text || ':' || item.occurrence_id::text END,
      'priority',item.priority,'badge',badge));
END $$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_start_notification_attempt(delivery public.notification_deliveries)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  INSERT INTO public.notification_attempts
    (workspace_id,schedule_id,generation,channel_id,attempt,scheduled_at,started_at,receipt_retry)
  SELECT delivery.workspace_id,delivery.schedule_id,delivery.generation,delivery.channel_id,delivery.attempt,
    s.instant,clock_timestamp(),delivery.receipt_retried_at IS NOT NULL
    FROM public.reminder_schedule s WHERE (s.workspace_id,s.id,s.generation)=(delivery.workspace_id,delivery.schedule_id,delivery.generation);
EXCEPTION WHEN query_canceled OR OTHERS THEN
  PERFORM public.notesapp_count_notification_diagnostics_failure();
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_start_notification_attempt(public.notification_deliveries) FROM PUBLIC;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.begin_dispatch(token uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE dispatch jsonb; delivery public.notification_deliveries%ROWTYPE;
BEGIN
  dispatch := public.notesapp_begin_dispatch(token);
  IF dispatch IS NULL THEN RETURN NULL; END IF;
  SELECT d.* INTO STRICT delivery FROM public.notification_deliveries d WHERE d.claim_token=token;
  IF delivery.state='dispatching' THEN
    PERFORM public.notesapp_start_notification_attempt(delivery);
  END IF;
  RETURN dispatch || jsonb_build_object('deliveryId',
    delivery.schedule_id::text || '_' || delivery.generation::text || '_' || delivery.channel_id::text,
    'receiptId',delivery.receipt_id,'received',delivery.received_at IS NOT NULL,
    'receiptResend',delivery.provider_accepted_at IS NOT NULL);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.start_receipt_resend(token uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE delivery public.notification_deliveries%ROWTYPE;
BEGIN
  UPDATE public.notification_deliveries d
  SET state='dispatching',attempt=attempt+1,claim_expiry=clock_timestamp()+interval '60 seconds',
    outcome_reason=NULL,receipt_retry_at=NULL,receipt_retried_at=clock_timestamp()
  FROM public.reminder_schedule s, public.notification_channels c
  WHERE d.claim_token=token AND d.state='claimed' AND d.claim_expiry>clock_timestamp()
    AND d.receipt_retry_at IS NOT NULL AND d.receipt_retried_at IS NULL AND d.received_at IS NULL
    AND (s.workspace_id,s.id,s.generation)=(d.workspace_id,d.schedule_id,d.generation)
    AND s.state='planned' AND s.instant>clock_timestamp()-interval '12 hours'
    AND (c.account_id,c.id,c.revision)=(d.recipient_id,d.channel_id,d.channel_revision)
    AND c.enabled AND c.kind='webpush'
  RETURNING d.* INTO delivery;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM public.notesapp_start_notification_attempt(delivery);
  RETURN true;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.start_receipt_resend(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.start_receipt_resend(uuid) TO notesapp_worker;
--> statement-breakpoint
CREATE FUNCTION public.cancel_receipt_resend(token uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  WITH cancelled AS (
    UPDATE public.notification_deliveries
    SET state='accepted',attempt=attempt-1,
      outcome_reason=CASE WHEN received_at IS NULL THEN 'receipt_resend_not_sent' ELSE 'receipt_confirmed' END,
      receipt_retry_at=CASE WHEN received_at IS NULL THEN clock_timestamp()+interval '30 seconds' END,
      receipt_retried_at=NULL,claim_token=NULL,claim_expiry=NULL
    WHERE claim_token=token AND state='dispatching' AND receipt_retried_at IS NOT NULL
    RETURNING workspace_id,schedule_id,generation,channel_id,attempt+1 AS cancelled_attempt
  )
  DELETE FROM public.notification_attempts a USING cancelled d
    WHERE (a.workspace_id,a.schedule_id,a.generation,a.channel_id,a.attempt)=
      (d.workspace_id,d.schedule_id,d.generation,d.channel_id,d.cancelled_attempt)
      AND a.receipt_retry AND a.finished_at IS NULL;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.cancel_receipt_resend(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.cancel_receipt_resend(uuid) TO notesapp_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_cancel_channel_deliveries() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' OR NEW.revision<>OLD.revision OR NOT NEW.enabled THEN
    UPDATE public.notification_deliveries
    SET state=CASE WHEN provider_accepted_at IS NULL THEN 'cancelled' ELSE 'accepted' END,
      outcome_reason='channel_changed',finished_at=coalesce(finished_at,now()),
      claim_token=NULL,claim_expiry=NULL,receipt_retry_at=NULL
    WHERE channel_id=OLD.id AND recipient_id=OLD.account_id
      AND (state IN ('pending','claimed','retry') OR (state='accepted' AND receipt_retry_at IS NOT NULL));
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_finish_notification_attempt(
  delivery public.notification_deliveries, result text, http_status integer, failure text
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  UPDATE public.notification_attempts a
  SET finished_at=clock_timestamp(),status_code=http_status,outcome=result,failure_kind=failure
  WHERE (a.workspace_id,a.schedule_id,a.generation,a.channel_id,a.attempt)=
    (delivery.workspace_id,delivery.schedule_id,delivery.generation,delivery.channel_id,delivery.attempt)
    AND a.finished_at IS NULL;
EXCEPTION WHEN query_canceled OR OTHERS THEN
  PERFORM public.notesapp_count_notification_diagnostics_failure();
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_finish_notification_attempt(public.notification_deliveries,text,integer,text) FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_close_notification_deliveries() RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE candidate record; delivery public.notification_deliveries%ROWTYPE; disposition text;
BEGIN
  FOR candidate IN
    SELECT d AS delivery, CASE WHEN d.received_at IS NOT NULL THEN 'receipt_confirmed'
      WHEN d.provider_accepted_at IS NOT NULL AND d.receipt_retried_at IS NOT NULL THEN 'receipt_resend_uncertain'
      WHEN s.generation<>d.generation OR s.state='cancelled' THEN 'occurrence_changed'
      WHEN s.instant <= now()-interval '12 hours' THEN 'missed_window' ELSE 'attempt_limit' END AS disposition
    FROM public.notification_deliveries d
    JOIN public.reminder_schedule s ON (s.workspace_id,s.id)=(d.workspace_id,d.schedule_id)
    WHERE (d.state IN ('pending','retry') OR (d.state='accepted' AND d.receipt_retry_at IS NOT NULL) OR
      (d.state IN ('claimed','dispatching') AND d.claim_expiry<=now()))
      AND (s.generation<>d.generation OR s.state='cancelled' OR
        s.instant<=now()-interval '12 hours' OR
        (d.provider_accepted_at IS NULL AND d.attempt>=12 AND d.received_at IS NULL) OR
        (d.provider_accepted_at IS NOT NULL AND d.receipt_retry_at IS NULL))
    ORDER BY d.next_attempt,d.workspace_id,d.schedule_id,d.generation,d.channel_id
    LIMIT 64 FOR UPDATE OF d SKIP LOCKED
  LOOP
    delivery := candidate.delivery;
    disposition := candidate.disposition;
    UPDATE public.notification_deliveries d
    SET state=CASE WHEN provider_accepted_at IS NOT NULL OR received_at IS NOT NULL THEN 'accepted'
      WHEN disposition='occurrence_changed' THEN 'cancelled' ELSE 'dead_letter' END,
      outcome_reason=disposition,finished_at=coalesce(finished_at,clock_timestamp()),
      claim_token=NULL,claim_expiry=NULL,receipt_retry_at=NULL
    WHERE (d.workspace_id,d.schedule_id,d.generation,d.channel_id)=
      (delivery.workspace_id,delivery.schedule_id,delivery.generation,delivery.channel_id);
    IF delivery.state='dispatching' THEN
      PERFORM public.notesapp_finish_notification_attempt(delivery,'uncertain',NULL,'lease_expired');
    END IF;
  END LOOP;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_close_notification_deliveries() FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION public.claim_deliveries(kinds text[], allow_receipt_resends boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE delivery public.notification_deliveries%ROWTYPE; token uuid := gen_random_uuid();
BEGIN
  SELECT d.* INTO delivery
  FROM public.notification_deliveries d
  JOIN public.reminder_schedule s ON (s.workspace_id,s.id,s.generation)=(d.workspace_id,d.schedule_id,d.generation)
  JOIN public.notification_channels c ON (c.account_id,c.id)=(d.recipient_id,d.channel_id)
  WHERE c.kind=ANY(kinds) AND s.state='planned' AND s.instant>now()-interval '12 hours'
    AND ((d.provider_accepted_at IS NULL AND (d.attempt<12 OR d.received_at IS NOT NULL) AND (
      (d.state IN ('pending','retry') AND d.next_attempt<=now()) OR
      (d.state IN ('claimed','dispatching') AND d.claim_expiry<=now()))) OR
      (allow_receipt_resends AND d.receipt_retry_at<=now() AND d.received_at IS NULL AND d.receipt_retried_at IS NULL AND
        (d.state='accepted' OR (d.state='claimed' AND d.claim_expiry<=now()))))
  ORDER BY coalesce(d.receipt_retry_at,d.next_attempt),d.workspace_id,d.schedule_id,d.generation,d.channel_id
  LIMIT 1 FOR UPDATE OF d SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF delivery.state='dispatching' THEN
    PERFORM public.notesapp_finish_notification_attempt(delivery,'uncertain',NULL,'lease_expired');
  END IF;
  UPDATE public.notification_deliveries d
  SET state='claimed',claim_token=token,claim_expiry=clock_timestamp()+interval '60 seconds'
  WHERE (d.workspace_id,d.schedule_id,d.generation,d.channel_id)=
    (delivery.workspace_id,delivery.schedule_id,delivery.generation,delivery.channel_id);
  RETURN token;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.claim_deliveries(text[],boolean) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.claim_deliveries(text[],boolean) TO notesapp_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.claim_deliveries(kinds text[]) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT public.claim_deliveries(kinds,false);
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.plan_due_schedules() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  BEGIN
    WITH expired AS (
      SELECT a.workspace_id,a.schedule_id,a.generation,a.channel_id,a.attempt
      FROM public.notification_attempts a
      WHERE a.started_at<now()-interval '168 hours'
      ORDER BY a.started_at LIMIT 256 FOR UPDATE SKIP LOCKED
    )
    DELETE FROM public.notification_attempts a USING expired e
    WHERE (a.workspace_id,a.schedule_id,a.generation,a.channel_id,a.attempt)=
      (e.workspace_id,e.schedule_id,e.generation,e.channel_id,e.attempt);
  EXCEPTION WHEN query_canceled OR OTHERS THEN
    PERFORM public.notesapp_count_notification_diagnostics_failure();
  END;
  PERFORM public.notesapp_close_notification_deliveries();
  RETURN public.notesapp_plan_due_schedules();
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_spend_reminder(reminder public.task_reminders, delivery public.notification_deliveries)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE item public.tasks%ROWTYPE; next_cursor bigint;
BEGIN
  UPDATE public.task_reminders r SET spent=true
  WHERE (r.workspace_id,r.task_id,r.id)=(reminder.workspace_id,reminder.task_id,reminder.id)
    AND NOT r.spent AND EXISTS (SELECT FROM public.reminder_schedule s
      WHERE (s.workspace_id,s.id,s.generation)=(delivery.workspace_id,delivery.schedule_id,delivery.generation)
        AND s.reminder_id=r.id AND s.state='planned');
  IF NOT FOUND THEN RETURN; END IF;

  UPDATE public.tasks SET revision=revision+1 WHERE (workspace_id,id)=(reminder.workspace_id,reminder.task_id)
    RETURNING * INTO STRICT item;
  INSERT INTO public.task_events (workspace_id,task_id,revision,account_id,command,changed_fields)
    VALUES(item.workspace_id,item.id,item.revision,delivery.recipient_id,'spendReminder','["reminders"]');
  UPDATE public.workspace_cursors SET last_cursor=last_cursor+1 WHERE workspace_id=item.workspace_id
    RETURNING last_cursor INTO STRICT next_cursor;
  INSERT INTO public.sync_changes(workspace_id,cursor,entity_kind,entity_id,visible_to_version_one,payload)
    VALUES(item.workspace_id,next_cursor,'task',item.id,false,jsonb_build_object('kind','task','task',public.notesapp_task_value(item)));
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_spend_reminder(public.task_reminders,public.notification_deliveries) FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION public.record_delivery_result(
  token uuid,result text,after_seconds integer,reason text,http_status integer,failure text,receipt_expected boolean
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE channel public.notification_channels%ROWTYPE; delivery public.notification_deliveries%ROWTYPE;
  expires timestamptz; retry_at timestamptz; resend_at timestamptz; next_state text; disposition text; retry_ceiling integer;
  monitor_receipt boolean := false;
  absolute_reminder public.task_reminders%ROWTYPE;
BEGIN
  IF result NOT IN ('accepted','retry','gone','refused') OR result IS NULL THEN
    RAISE EXCEPTION 'Unknown notification result';
  END IF;
  IF failure IS NOT NULL AND failure NOT IN ('timeout','network') THEN
    RAISE EXCEPTION 'Unknown notification failure';
  END IF;

  IF result='accepted' THEN
    SELECT r.* INTO absolute_reminder FROM public.notification_deliveries d
      JOIN public.reminder_schedule s ON (s.workspace_id,s.id,s.generation)=(d.workspace_id,d.schedule_id,d.generation)
      JOIN public.task_reminders r ON (r.workspace_id,r.task_id,r.id)=(s.workspace_id,s.task_id,s.reminder_id)
      WHERE d.claim_token=token AND r.kind='absolute' AND NOT r.spent;
    IF FOUND THEN
      PERFORM pg_advisory_xact_lock(hashtext(absolute_reminder.workspace_id::text)::bigint);
      PERFORM 1 FROM public.tasks t WHERE (t.workspace_id,t.id)=(absolute_reminder.workspace_id,absolute_reminder.task_id) FOR UPDATE;
    END IF;
  END IF;
  SELECT c.* INTO channel FROM public.notification_deliveries d
    JOIN public.notification_channels c ON (c.account_id,c.id)=(d.recipient_id,d.channel_id)
    WHERE d.claim_token=token FOR UPDATE OF c;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT d.* INTO delivery FROM public.notification_deliveries d
    WHERE d.claim_token=token AND d.claim_expiry>clock_timestamp() AND (d.state='dispatching'
      OR (d.state='claimed' AND d.provider_accepted_at IS NOT NULL)) FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF delivery.state='claimed' THEN
    UPDATE public.notification_deliveries SET state='accepted',
      outcome_reason=CASE WHEN received_at IS NULL THEN 'receipt_resend_not_sent' ELSE 'receipt_confirmed' END,
      receipt_retry_at=CASE WHEN result='retry' AND received_at IS NULL THEN clock_timestamp()+interval '30 seconds' END,
      claim_token=NULL,claim_expiry=NULL WHERE claim_token=token;
    RETURN;
  END IF;

  next_state := result;
  disposition := failure;
  IF delivery.provider_accepted_at IS NOT NULL THEN
    -- A resend cannot undo the first provider acceptance or schedule another resend.
    next_state := 'accepted';
    disposition := CASE WHEN result='accepted' THEN 'receipt_resend_completed' ELSE 'receipt_resend_failed' END;
  ELSIF delivery.received_at IS NOT NULL AND result<>'accepted' THEN
    next_state := 'accepted'; disposition := 'receipt_confirmed';
  ELSIF channel.revision<>delivery.channel_revision AND result<>'accepted' THEN
    next_state := 'cancelled'; disposition := 'channel_changed';
  ELSIF result='retry' THEN
    SELECT s.instant+interval '12 hours' INTO expires FROM public.reminder_schedule s
      WHERE s.workspace_id=delivery.workspace_id AND s.id=delivery.schedule_id AND s.generation=delivery.generation AND s.state='planned';
    retry_ceiling := least(1800,30*(1 << least(6,greatest(0,delivery.attempt-1))));
    retry_at := clock_timestamp()+make_interval(secs =>
      greatest(coalesce(after_seconds,0),retry_ceiling*(0.5+random()*0.5)));
    IF expires IS NULL THEN
      next_state := 'cancelled'; disposition := 'occurrence_changed';
    ELSIF delivery.attempt>=12 THEN
      next_state := 'dead_letter'; disposition := 'attempt_limit';
    ELSIF retry_at>=expires THEN
      next_state := 'dead_letter'; disposition := 'retry_window_expired';
    END IF;
  ELSIF result='refused' THEN
    next_state := 'dead_letter'; disposition := 'provider_refused';
  ELSIF result='gone' THEN
    next_state := 'dead_letter'; disposition := 'channel_gone';
  ELSIF receipt_expected AND delivery.receipt_id IS NOT NULL AND channel.enabled
    AND channel.revision=delivery.channel_revision AND channel.receipt_revision=channel.revision
  THEN
    monitor_receipt := true;
    IF delivery.received_at IS NULL THEN
      SELECT clock_timestamp()+interval '2 minutes' INTO resend_at FROM public.reminder_schedule s
        WHERE (s.workspace_id,s.id,s.generation)=(delivery.workspace_id,delivery.schedule_id,delivery.generation)
          AND s.state='planned' AND s.instant+interval '12 hours'>clock_timestamp()+interval '2 minutes';
    END IF;
  END IF;

  UPDATE public.notification_deliveries d
  SET state=next_state,next_attempt=coalesce(retry_at,next_attempt),
    outcome_reason=disposition,
    finished_at=CASE WHEN next_state<>'retry' THEN coalesce(finished_at,clock_timestamp()) END,
    provider_accepted_at=CASE WHEN result='accepted' AND (http_status IS NOT NULL OR d.received_at IS NULL)
      THEN coalesce(provider_accepted_at,clock_timestamp()) ELSE provider_accepted_at END,
    receipt_monitored=d.receipt_monitored OR monitor_receipt,
    receipt_retry_at=resend_at,claim_token=NULL,claim_expiry=NULL
  WHERE d.claim_token=token;
  PERFORM public.notesapp_finish_notification_attempt(delivery,
    CASE WHEN result='accepted' AND http_status IS NULL AND delivery.received_at IS NOT NULL THEN 'receipt_confirmed' ELSE result END,
    http_status,failure);

  UPDATE public.notification_channels SET last_success=CASE WHEN result='accepted' THEN clock_timestamp() ELSE last_success END,
    failure_count=CASE WHEN result='accepted' THEN 0 ELSE failure_count+1 END,
    enabled=CASE WHEN result='gone' THEN false ELSE enabled END,
    revision=CASE WHEN result='gone' THEN revision+1 ELSE revision END,
    disabled_reason=CASE WHEN result='gone' THEN coalesce(nullif(left(reason,250),''),'This channel is unavailable.') ELSE disabled_reason END
    WHERE account_id=channel.account_id AND id=channel.id AND revision=delivery.channel_revision;

  IF absolute_reminder.id IS NOT NULL THEN
    PERFORM public.notesapp_spend_reminder(absolute_reminder,delivery);
  END IF;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.record_delivery_result(uuid,text,integer,text,integer,text,boolean) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.record_delivery_result(uuid,text,integer,text,integer,text,boolean) TO notesapp_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.record_delivery_result(token uuid,result text,after_seconds integer,reason text,http_status integer)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT public.record_delivery_result(token,result,after_seconds,reason,http_status,NULL,false);
$$;
--> statement-breakpoint
CREATE FUNCTION public.record_notification_receipt(receipt uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE delivery public.notification_deliveries%ROWTYPE; absolute_reminder public.task_reminders%ROWTYPE;
BEGIN
  -- Keep the sender's lock order: absolute reminder task, channel, then delivery.
  SELECT r.* INTO absolute_reminder FROM public.notification_deliveries d
  JOIN public.reminder_schedule s ON (s.workspace_id,s.id,s.generation)=(d.workspace_id,d.schedule_id,d.generation)
  JOIN public.task_reminders r ON (r.workspace_id,r.task_id,r.id)=(s.workspace_id,s.task_id,s.reminder_id)
  WHERE d.receipt_id=receipt AND d.received_at IS NULL AND s.state='planned'
    AND s.instant>now()-interval '24 hours' AND r.kind='absolute' AND NOT r.spent;
  IF FOUND THEN
    PERFORM pg_advisory_xact_lock(hashtext(absolute_reminder.workspace_id::text)::bigint);
    PERFORM 1 FROM public.tasks t WHERE (t.workspace_id,t.id)=(absolute_reminder.workspace_id,absolute_reminder.task_id) FOR UPDATE;
  END IF;

  PERFORM 1 FROM public.notification_channels c
  JOIN public.notification_deliveries d ON (d.recipient_id,d.channel_id)=(c.account_id,c.id)
  WHERE d.receipt_id=receipt AND d.received_at IS NULL FOR UPDATE OF c;
  IF NOT FOUND THEN RETURN; END IF;

  UPDATE public.notification_deliveries d SET received_at=clock_timestamp(),receipt_retry_at=NULL,
    state=CASE WHEN d.state IN ('dead_letter','retry','claimed') THEN 'accepted' ELSE d.state END,
    outcome_reason=CASE WHEN d.state IN ('dead_letter','retry','claimed') THEN 'receipt_confirmed' ELSE d.outcome_reason END,
    finished_at=CASE WHEN d.state IN ('dead_letter','retry','claimed') THEN clock_timestamp() ELSE d.finished_at END,
    claim_token=CASE WHEN d.state='claimed' THEN NULL ELSE d.claim_token END,
    claim_expiry=CASE WHEN d.state='claimed' THEN NULL ELSE d.claim_expiry END
  FROM public.reminder_schedule s
  WHERE (d.workspace_id,d.schedule_id,d.generation)=(s.workspace_id,s.id,s.generation)
    AND d.receipt_id=receipt AND d.received_at IS NULL AND s.instant>now()-interval '24 hours'
  RETURNING d.* INTO delivery;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE public.notification_channels c SET receipt_revision=delivery.channel_revision
  WHERE (c.account_id,c.id,c.revision)=(delivery.recipient_id,delivery.channel_id,delivery.channel_revision) AND c.enabled
    AND c.receipt_revision IS DISTINCT FROM delivery.channel_revision;
  IF absolute_reminder.id IS NOT NULL THEN
    PERFORM public.notesapp_spend_reminder(absolute_reminder,delivery);
  END IF;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.record_notification_receipt(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.record_notification_receipt(uuid) TO notesapp_worker;
--> statement-breakpoint
CREATE FUNCTION public.notification_delivery_health() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH receipts AS (
    SELECT count(*) FILTER (WHERE d.received_at IS NULL) AS unconfirmed,
      count(*) FILTER (WHERE d.receipt_monitored) AS monitored,
      count(*) FILTER (WHERE d.receipt_monitored AND d.received_at IS NULL) AS gaps
    FROM public.notification_deliveries d
    WHERE d.finished_at>=now()-interval '1 hour'
      AND d.provider_accepted_at BETWEEN now()-interval '1 hour' AND now()-interval '5 minutes'
      AND d.receipt_id IS NOT NULL
  )
  SELECT jsonb_build_object(
    'overdueSchedules', (SELECT count(*) FROM public.reminder_schedule s
      WHERE s.state='pending' AND s.instant<now()-interval '2 minutes'),
    'overdueDeliveries', (SELECT count(*) FROM public.notification_deliveries d
      JOIN public.reminder_schedule s ON (s.workspace_id,s.id,s.generation)=(d.workspace_id,d.schedule_id,d.generation)
      WHERE d.state IN ('pending','claimed','dispatching','retry') AND d.provider_accepted_at IS NULL
        AND s.instant<now()-interval '2 minutes'),
    'missedSchedules', (SELECT count(*) FROM public.reminder_schedule s
      WHERE s.finished_at>=now()-interval '1 hour' AND s.outcome_reason='missed_window'),
    'failedAttempts', (SELECT count(*) FROM public.notification_attempts a
      WHERE a.started_at>=now()-interval '15 minutes' AND a.outcome IN ('retry','gone','refused','uncertain')),
    'deadLetters', (SELECT count(*) FROM public.notification_deliveries d
      WHERE d.finished_at>=now()-interval '1 hour' AND d.state='dead_letter' AND d.received_at IS NULL),
    'acceptedWithoutReceipt', receipts.unconfirmed,
    'monitoredReceipts', receipts.monitored,
    'monitoredReceiptGaps', receipts.gaps,
    'receiptResends', (SELECT count(*) FROM public.notification_deliveries d
      WHERE d.finished_at>=now()-interval '13 hours' AND d.receipt_retried_at>=now()-interval '1 hour'),
    'maxDispatchLagSeconds', (SELECT coalesce(ceil(max(extract(epoch FROM a.started_at-a.scheduled_at))),0)
      FROM public.notification_attempts a WHERE a.started_at>=now()-interval '15 minutes' AND a.attempt=1)
  ) FROM receipts;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notification_delivery_health() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notification_delivery_health() TO notesapp_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 67; $$;
