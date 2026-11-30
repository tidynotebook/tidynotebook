ALTER TYPE "public"."sync_entity_kind" ADD VALUE 'task';--> statement-breakpoint
ALTER TYPE "public"."sync_entity_kind" ADD VALUE 'task_completion';--> statement-breakpoint
ALTER TYPE "public"."sync_entity_kind" ADD VALUE 'task_reopen';--> statement-breakpoint
ALTER TYPE "public"."sync_entity_kind" ADD VALUE 'task_purge';--> statement-breakpoint
CREATE TABLE "notification_channels" (
	"account_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"public_config" jsonb NOT NULL,
	"sealed_config" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"show_task_name" boolean DEFAULT true NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"last_success" timestamp with time zone,
	"failure_count" integer DEFAULT 0 NOT NULL,
	"disabled_reason" text,
	CONSTRAINT "notification_channels_account_id_id_pk" PRIMARY KEY("account_id","id")
);
--> statement-breakpoint
CREATE TABLE "notification_deliveries" (
	"workspace_id" uuid NOT NULL,
	"schedule_id" uuid NOT NULL,
	"generation" integer NOT NULL,
	"channel_id" uuid NOT NULL,
	"recipient_id" uuid NOT NULL,
	"channel_revision" integer NOT NULL,
	"state" text NOT NULL,
	"attempt" integer DEFAULT 0 NOT NULL,
	"next_attempt" timestamp with time zone NOT NULL,
	"claim_token" uuid,
	"claim_expiry" timestamp with time zone,
	CONSTRAINT "notification_deliveries_workspace_id_schedule_id_generation_channel_id_pk" PRIMARY KEY("workspace_id","schedule_id","generation","channel_id")
);
--> statement-breakpoint
CREATE TABLE "reminder_schedule" (
	"workspace_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"reminder_id" uuid NOT NULL,
	"occurrence_id" uuid NOT NULL,
	"recipient_id" uuid NOT NULL,
	"instant" timestamp with time zone NOT NULL,
	"generation" integer NOT NULL,
	"preference_version" integer NOT NULL,
	"state" text NOT NULL,
	CONSTRAINT "reminder_schedule_workspace_id_id_pk" PRIMARY KEY("workspace_id","id"),
	CONSTRAINT "reminder_occurrence_key" UNIQUE("workspace_id","task_id","reminder_id","occurrence_id")
);
--> statement-breakpoint
CREATE TABLE "schedule_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid,
	"workspace_id" uuid,
	"task_id" uuid,
	"preference_version" integer NOT NULL,
	"after_workspace" uuid,
	"after_task" uuid,
	CONSTRAINT "schedule_account_request_key" UNIQUE("account_id"),
	CONSTRAINT "schedule_task_request_key" UNIQUE("workspace_id","task_id"),
	CONSTRAINT "schedule_request_target" CHECK (("schedule_requests"."account_id" is not null and "schedule_requests"."task_id" is null and "schedule_requests"."workspace_id" is null) or ("schedule_requests"."account_id" is null and "schedule_requests"."task_id" is not null and "schedule_requests"."workspace_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "task_completions" (
	"workspace_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"occurrence_id" uuid NOT NULL,
	"due_date" date,
	"due_time" text,
	"completed_at" timestamp with time zone NOT NULL,
	"completed_by" uuid NOT NULL,
	CONSTRAINT "task_completions_workspace_id_id_pk" PRIMARY KEY("workspace_id","id"),
	CONSTRAINT "task_completions_occurrence_key" UNIQUE("workspace_id","task_id","occurrence_id")
);
--> statement-breakpoint
CREATE TABLE "task_events" (
	"workspace_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"account_id" uuid NOT NULL,
	"grant_id" text,
	"device_id" text,
	"command" text NOT NULL,
	"changed_fields" jsonb NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_events_workspace_id_task_id_revision_pk" PRIMARY KEY("workspace_id","task_id","revision")
);
--> statement-breakpoint
CREATE TABLE "task_reminders" (
	"workspace_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"kind" text NOT NULL,
	"minutes" integer,
	"local_date" date,
	"local_time" text,
	"occurrence_id" uuid,
	"spent" boolean DEFAULT false NOT NULL,
	CONSTRAINT "task_reminders_workspace_id_task_id_id_pk" PRIMARY KEY("workspace_id","task_id","id"),
	CONSTRAINT "task_reminders_kind_check" CHECK (("task_reminders"."kind"='automatic' and "task_reminders"."minutes" is null and "task_reminders"."local_date" is null and "task_reminders"."local_time" is null and "task_reminders"."occurrence_id" is null) or
 ("task_reminders"."kind"='relative' and "task_reminders"."minutes" is not null and "task_reminders"."minutes" between 0 and 40320 and "task_reminders"."local_date" is null and "task_reminders"."local_time" is null and "task_reminders"."occurrence_id" is null) or
 ("task_reminders"."kind"='absolute' and "task_reminders"."minutes" is null and "task_reminders"."local_date" is not null and "task_reminders"."local_time" is not null and "task_reminders"."occurrence_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"workspace_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"due_date" date,
	"due_time" text,
	"priority" integer DEFAULT 4 NOT NULL,
	"assignee_id" uuid,
	"repeat" jsonb,
	"occurrence_id" uuid NOT NULL,
	"position" text NOT NULL,
	"source_url" text,
	"source_key" text,
	"source_client_id" text,
	"state" text DEFAULT 'open' NOT NULL,
	"trashed_at" timestamp with time zone,
	"trash_token" uuid,
	"revision" integer NOT NULL,
	"field_revisions" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"created_by_grant" text,
	CONSTRAINT "tasks_workspace_id_id_pk" PRIMARY KEY("workspace_id","id"),
	CONSTRAINT "tasks_state_check" CHECK ("tasks"."state" in ('open','completed')),
	CONSTRAINT "tasks_fields_check" CHECK (length(btrim("tasks"."title")) between 1 and 500 and length("tasks"."description") <= 10000 and "tasks"."priority" between 1 and 4 and "tasks"."revision" > 0 and ("tasks"."due_time" is null or "tasks"."due_date" is not null) and ("tasks"."repeat" is null or "tasks"."due_date" is not null) and (("tasks"."trashed_at" is null) = ("tasks"."trash_token" is null)))
);
--> statement-breakpoint
ALTER TABLE "snapshot_items" ALTER COLUMN "file_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "snapshot_items" ALTER COLUMN "revision_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "account_preferences" ADD COLUMN "time_zone" text;--> statement-breakpoint
ALTER TABLE "account_preferences" ADD COLUMN "time_zone_automatic" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "account_preferences" ADD COLUMN "task_preference_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "account_preferences" ADD COLUMN "task_all_workspaces" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "account_preferences" ADD COLUMN "automatic_reminder_minutes" integer DEFAULT 0;--> statement-breakpoint
ALTER TABLE "snapshot_items" ADD COLUMN "kind" text DEFAULT 'file' NOT NULL;--> statement-breakpoint
ALTER TABLE "snapshot_items" ADD COLUMN "payload" jsonb;--> statement-breakpoint
ALTER TABLE "snapshots" ADD COLUMN "protocol_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "snapshots" ADD COLUMN "includes_notes" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "snapshots" ADD COLUMN "includes_tasks" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sync_changes" ADD COLUMN "visible_to_version_one" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "sync_changes" ADD COLUMN "payload" jsonb;--> statement-breakpoint
ALTER TABLE "notification_channels" ADD CONSTRAINT "notification_channels_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_workspace_id_schedule_id_reminder_schedule_workspace_id_id_fk" FOREIGN KEY ("workspace_id","schedule_id") REFERENCES "public"."reminder_schedule"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_recipient_id_channel_id_notification_channels_account_id_id_fk" FOREIGN KEY ("recipient_id","channel_id") REFERENCES "public"."notification_channels"("account_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder_schedule" ADD CONSTRAINT "reminder_schedule_recipient_id_accounts_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder_schedule" ADD CONSTRAINT "reminder_schedule_workspace_id_task_id_reminder_id_task_reminders_workspace_id_task_id_id_fk" FOREIGN KEY ("workspace_id","task_id","reminder_id") REFERENCES "public"."task_reminders"("workspace_id","task_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedule_requests" ADD CONSTRAINT "schedule_requests_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedule_requests" ADD CONSTRAINT "schedule_requests_workspace_id_task_id_tasks_workspace_id_id_fk" FOREIGN KEY ("workspace_id","task_id") REFERENCES "public"."tasks"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_completions" ADD CONSTRAINT "task_completions_completed_by_accounts_id_fk" FOREIGN KEY ("completed_by") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_completions" ADD CONSTRAINT "task_completions_workspace_id_task_id_tasks_workspace_id_id_fk" FOREIGN KEY ("workspace_id","task_id") REFERENCES "public"."tasks"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_events" ADD CONSTRAINT "task_events_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_events" ADD CONSTRAINT "task_events_workspace_id_task_id_tasks_workspace_id_id_fk" FOREIGN KEY ("workspace_id","task_id") REFERENCES "public"."tasks"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_reminders" ADD CONSTRAINT "task_reminders_workspace_id_task_id_tasks_workspace_id_id_fk" FOREIGN KEY ("workspace_id","task_id") REFERENCES "public"."tasks"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assignee_id_accounts_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_created_by_accounts_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deliveries_next_idx" ON "notification_deliveries" USING btree ("state","next_attempt");--> statement-breakpoint
CREATE INDEX "deliveries_claim_idx" ON "notification_deliveries" USING btree ("claim_expiry");--> statement-breakpoint
CREATE INDEX "reminder_pending_idx" ON "reminder_schedule" USING btree ("state","instant") WHERE "reminder_schedule"."state" = 'pending';--> statement-breakpoint
CREATE INDEX "task_completions_time_idx" ON "task_completions" USING btree ("workspace_id","completed_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "task_single_automatic_idx" ON "task_reminders" USING btree ("workspace_id","task_id") WHERE "task_reminders"."kind" = 'automatic';--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_source_idx" ON "tasks" USING btree ("workspace_id","source_client_id","source_key");--> statement-breakpoint
CREATE INDEX "tasks_workspace_due_idx" ON "tasks" USING btree ("workspace_id","state","due_date","due_time");--> statement-breakpoint
CREATE INDEX "tasks_assignee_due_idx" ON "tasks" USING btree ("assignee_id","state","due_date","due_time");--> statement-breakpoint
CREATE INDEX "tasks_trash_idx" ON "tasks" USING btree ("workspace_id","trashed_at");--> statement-breakpoint
CREATE INDEX "sync_changes_v1_cursor_idx" ON "sync_changes" USING btree ("workspace_id","cursor") WHERE "sync_changes"."visible_to_version_one";--> statement-breakpoint
ALTER TABLE "snapshot_items" ADD CONSTRAINT "snapshot_item_content" CHECK (("snapshot_items"."kind" = 'file' and "snapshot_items"."file_id" is not null and "snapshot_items"."revision_id" is not null and "snapshot_items"."payload" is null) or
      ("snapshot_items"."kind" = 'task' and "snapshot_items"."file_id" is null and "snapshot_items"."revision_id" is null and "snapshot_items"."payload" is not null));--> statement-breakpoint
DO $$
DECLARE
  name text;
  write_role text := 'public.notesapp_member_role(workspace_id) in (''owner'', ''admin'', ''editor'')';
BEGIN
  FOREACH name IN ARRAY ARRAY['tasks','task_reminders','task_completions','task_events','reminder_schedule','notification_deliveries','notification_channels','schedule_requests'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', name);
    EXECUTE format('CREATE POLICY task_schema_owner ON public.%I TO %I USING (true) WITH CHECK (true)', name, current_user);
  END LOOP;
  FOREACH name IN ARRAY ARRAY['tasks','task_reminders','task_completions','task_events'] LOOP
    EXECUTE format('CREATE POLICY task_read ON public.%I FOR SELECT TO notesapp_app USING (public.notesapp_is_member(workspace_id))', name);
    EXECUTE format('CREATE POLICY task_insert ON public.%I FOR INSERT TO notesapp_app WITH CHECK (%s)', name, write_role);
    EXECUTE format('GRANT SELECT, INSERT ON public.%I TO notesapp_app', name);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.notesapp_guard_locked_write(''workspace_id'', ''workspace'')',name || '_locked_guard',name);
  END LOOP;
  FOREACH name IN ARRAY ARRAY['tasks','task_reminders'] LOOP
    EXECUTE format('CREATE POLICY task_update ON public.%I FOR UPDATE TO notesapp_app USING (%s) WITH CHECK (%s)', name, write_role, write_role);
    EXECUTE format('GRANT UPDATE ON public.%I TO notesapp_app',name);
  END LOOP;
  FOREACH name IN ARRAY ARRAY['task_reminders','task_completions'] LOOP
    EXECUTE format('CREATE POLICY task_remove ON public.%I FOR DELETE TO notesapp_app USING (%s)', name, write_role);
    EXECUTE format('GRANT DELETE ON public.%I TO notesapp_app',name);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE POLICY task_purge ON public.tasks FOR DELETE TO notesapp_app
USING (trashed_at IS NOT NULL AND public.notesapp_member_role(workspace_id) IN ('owner','admin'));
--> statement-breakpoint
GRANT DELETE ON public.tasks TO notesapp_app;
--> statement-breakpoint
CREATE POLICY own_channel ON public.notification_channels TO notesapp_app
USING (account_id = public.notesapp_current_account()) WITH CHECK (account_id = public.notesapp_current_account());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notification_channels TO notesapp_app;
--> statement-breakpoint
CREATE TRIGGER notification_channels_locked_guard BEFORE INSERT OR UPDATE OR DELETE ON public.notification_channels
FOR EACH ROW EXECUTE FUNCTION public.notesapp_guard_locked_write('account_id','account');
--> statement-breakpoint
CREATE FUNCTION public.notesapp_version_task_preferences() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.task_preference_version := CASE
      WHEN ROW(NEW.time_zone, NEW.time_zone_automatic, NEW.automatic_reminder_minutes)
        IS DISTINCT FROM ROW(NULL::text, true, 0) THEN 1 ELSE 0 END;
  ELSE
    NEW.task_preference_version := OLD.task_preference_version;
    IF ROW(NEW.time_zone, NEW.time_zone_automatic, NEW.automatic_reminder_minutes)
      IS DISTINCT FROM ROW(OLD.time_zone, OLD.time_zone_automatic, OLD.automatic_reminder_minutes) THEN
      NEW.task_preference_version := OLD.task_preference_version + 1;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER task_preference_version BEFORE INSERT OR UPDATE ON public.account_preferences
FOR EACH ROW EXECUTE FUNCTION public.notesapp_version_task_preferences();
--> statement-breakpoint
CREATE FUNCTION public.notesapp_request_account_schedules() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.task_preference_version = 0 THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND NEW.task_preference_version = OLD.task_preference_version THEN RETURN NULL; END IF;
  INSERT INTO public.schedule_requests (id, account_id, preference_version)
  VALUES (gen_random_uuid(), NEW.account_id, NEW.task_preference_version)
  ON CONFLICT (account_id) DO UPDATE SET preference_version = excluded.preference_version,
    after_workspace = NULL, after_task = NULL;
  RETURN NULL;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_request_account_schedules() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER request_account_schedules AFTER INSERT OR UPDATE ON public.account_preferences
FOR EACH ROW EXECUTE FUNCTION public.notesapp_request_account_schedules();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 49; $$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_task_clock(p_workspace uuid, p_assignee uuid, p_creator uuid)
RETURNS TABLE (zone text, automatic_minutes integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce(pref.time_zone, 'UTC'),
         CASE WHEN pref.account_id IS NULL THEN 0 ELSE pref.automatic_reminder_minutes END
  FROM public.memberships m
  LEFT JOIN public.account_preferences pref ON pref.account_id = m.account_id
  WHERE m.workspace_id = p_workspace AND public.notesapp_is_member(p_workspace)
    AND (m.account_id = p_assignee OR (p_assignee IS NULL AND
         (m.account_id = p_creator OR m.role = 'owner')))
  ORDER BY CASE WHEN m.account_id = p_creator THEN 0 ELSE 1 END, m.account_id
  LIMIT 1
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_task_clock(uuid, uuid, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_task_clock(uuid, uuid, uuid) TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_task_value(t public.tasks) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object(
    'workspaceId',t.workspace_id,'id',t.id,'title',t.title,'description',t.description,
    'due',CASE WHEN t.due_date IS NOT NULL THEN jsonb_strip_nulls(jsonb_build_object('date',t.due_date,'time',t.due_time)) END,
    'priority',t.priority,'assigneeId',t.assignee_id,'repeat',t.repeat,
    'occurrenceId',t.occurrence_id,'position',t.position,
    'source',CASE WHEN t.source_url IS NOT NULL OR t.source_key IS NOT NULL THEN
      jsonb_build_object('url',t.source_url,'key',t.source_key,'clientId',t.source_client_id) END,
    'state',t.state,'trashedAt',t.trashed_at,'trashToken',t.trash_token,'revision',t.revision,
    'createdBy',t.created_by,'createdByGrant',t.created_by_grant,
    'reminders',coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',r.id,'kind',r.kind,'date',r.local_date,'time',r.local_time,'minutes',r.minutes,
      'occurrenceId',r.occurrence_id,'spent',CASE WHEN r.kind='absolute' THEN r.spent END
    )) ORDER BY r.id) FROM public.task_reminders r
      WHERE r.workspace_id=t.workspace_id AND r.task_id=t.id),'[]'::jsonb)
  )
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_task_value(public.tasks) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_task_value(public.tasks) TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_snapshot_tasks(p_workspace uuid, p_cutoff timestamptz)
RETURNS SETOF public.tasks
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
  SELECT t.* FROM public.tasks t WHERE t.workspace_id = p_workspace AND
    (t.state = 'open' OR t.trashed_at IS NOT NULL OR EXISTS (
      SELECT 1 FROM public.task_completions c WHERE c.workspace_id = t.workspace_id
        AND c.task_id = t.id AND c.completed_at >= p_cutoff))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_snapshot_tasks(uuid,timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_snapshot_tasks(uuid,timestamptz) TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_freeze_snapshot_tasks(p_token text, p_cutoff timestamptz)
RETURNS void
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
  INSERT INTO public.snapshot_items (token_hash,ordinal,workspace_id,kind,payload)
  SELECT s.token_hash,
    (SELECT coalesce(max(i.ordinal)+1,0) FROM public.snapshot_items i WHERE i.token_hash=s.token_hash)
      + row_number() OVER (ORDER BY t.id) - 1,
    s.workspace_id,'task',jsonb_build_object('kind','task','task',public.notesapp_task_value(t),
      'completions',coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id',c.id,'workspaceId',c.workspace_id,'taskId',c.task_id,'occurrenceId',c.occurrence_id,
        'due',CASE WHEN c.due_date IS NOT NULL THEN jsonb_strip_nulls(jsonb_build_object('date',c.due_date,'time',c.due_time)) END,
        'completedAt',c.completed_at,'completedBy',c.completed_by) ORDER BY c.completed_at,c.id)
        FROM public.task_completions c WHERE c.workspace_id=t.workspace_id AND c.task_id=t.id
        AND c.completed_at >= p_cutoff),'[]'::jsonb))
  FROM public.snapshots s CROSS JOIN LATERAL public.notesapp_snapshot_tasks(s.workspace_id,p_cutoff) t
  WHERE s.token_hash=p_token AND s.account_id=public.notesapp_current_account()
    AND s.protocol_version=2 AND s.includes_tasks
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_freeze_snapshot_tasks(text,timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_freeze_snapshot_tasks(text,timestamptz) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_membership_changed(p_workspace uuid, p_account uuid, p_removed boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  next_cursor bigint;
  changed_task public.tasks;
BEGIN
  UPDATE public.workspace_cursors SET last_cursor = last_cursor + 1
    WHERE workspace_id = p_workspace RETURNING last_cursor INTO STRICT next_cursor;
  INSERT INTO public.sync_changes (workspace_id, cursor, entity_kind, entity_id, deleted)
    VALUES (p_workspace, next_cursor, 'membership', p_account, p_removed);
  IF p_removed THEN
    FOR changed_task IN
      UPDATE public.tasks SET assignee_id=NULL, revision=revision+1,
        field_revisions=field_revisions || jsonb_build_object('assigneeId',revision+1)
      WHERE workspace_id=p_workspace AND assignee_id=p_account RETURNING *
    LOOP
      INSERT INTO public.task_events (workspace_id,task_id,revision,account_id,command,changed_fields)
        VALUES (p_workspace,changed_task.id,changed_task.revision,
          coalesce(public.notesapp_current_account(),p_account),'unassign','["assigneeId"]');
      INSERT INTO public.sync_changes
        (workspace_id,cursor,entity_kind,entity_id,visible_to_version_one,payload)
        VALUES (p_workspace,next_cursor,'task',changed_task.id,false,
          jsonb_build_object('kind','task','task',public.notesapp_task_value(changed_task)));
    END LOOP;
    UPDATE public.reminder_schedule SET state='cancelled' WHERE workspace_id=p_workspace
      AND recipient_id=p_account AND state IN ('pending','planned');
    UPDATE public.notification_deliveries SET state='cancelled',claim_token=NULL,claim_expiry=NULL
      WHERE workspace_id=p_workspace AND recipient_id=p_account
      AND state IN ('pending','claimed','retry');
  END IF;
  PERFORM pg_notify('notesapp_sync','a:' || p_account::text);
END $$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_task_source_client(p_grant text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT c.client_id FROM public.auth_oauth_consent c
  JOIN public.account_identities ai ON ai.auth_user_id=c.user_id
  WHERE c.id=p_grant AND ai.account_id=public.notesapp_current_account()
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_task_source_client(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_task_source_client(text) TO notesapp_app;
