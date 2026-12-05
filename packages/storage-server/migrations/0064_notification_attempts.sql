CREATE TABLE "notification_attempts" (
	"workspace_id" uuid NOT NULL,
	"schedule_id" uuid NOT NULL,
	"generation" integer NOT NULL,
	"channel_id" uuid NOT NULL,
	"attempt" integer NOT NULL,
	"scheduled_at" timestamp with time zone NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"status_code" integer,
	"outcome" text,
	CONSTRAINT "notification_attempts_pkey" PRIMARY KEY("workspace_id","schedule_id","generation","channel_id","attempt")
);
--> statement-breakpoint
ALTER TABLE "notification_attempts" ADD CONSTRAINT "notification_attempts_delivery_fkey" FOREIGN KEY ("workspace_id","schedule_id","generation","channel_id") REFERENCES "public"."notification_deliveries"("workspace_id","schedule_id","generation","channel_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_attempts_started_idx" ON "notification_attempts" USING btree ("started_at");--> statement-breakpoint
CREATE SEQUENCE "public"."notification_diagnostics_failures" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE FUNCTION public.notesapp_count_notification_diagnostics_failure() RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM nextval('public.notification_diagnostics_failures');
EXCEPTION WHEN query_canceled OR OTHERS THEN
  NULL;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_count_notification_diagnostics_failure() FROM PUBLIC;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.begin_dispatch(token uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE dispatch jsonb;
  delivery record;
BEGIN
  dispatch := public.notesapp_begin_dispatch(token);
  IF dispatch IS NULL THEN RETURN NULL; END IF;
  SELECT d.workspace_id,d.schedule_id,d.generation,d.channel_id,d.attempt INTO STRICT delivery
    FROM public.notification_deliveries d WHERE d.claim_token=token;
  BEGIN
    INSERT INTO public.notification_attempts
      (workspace_id,schedule_id,generation,channel_id,attempt,scheduled_at,started_at)
    SELECT delivery.workspace_id,delivery.schedule_id,delivery.generation,delivery.channel_id,delivery.attempt,s.instant,clock_timestamp()
      FROM public.reminder_schedule s WHERE (s.workspace_id,s.id)=(delivery.workspace_id,delivery.schedule_id);
  EXCEPTION WHEN query_canceled OR OTHERS THEN
    PERFORM public.notesapp_count_notification_diagnostics_failure();
  END;
  RETURN dispatch || jsonb_build_object('deliveryId',
    delivery.schedule_id::text || '_' || delivery.generation::text || '_' || delivery.channel_id::text);
END;
$$;
--> statement-breakpoint
ALTER FUNCTION public.record_delivery_result(uuid,text,integer,text) RENAME TO notesapp_record_delivery_result;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.notesapp_record_delivery_result(uuid,text,integer,text) FROM notesapp_worker;
--> statement-breakpoint
CREATE FUNCTION public.record_delivery_result(token uuid,result text,after_seconds integer,reason text,http_status integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE delivery record;
BEGIN
  SELECT d.workspace_id,d.schedule_id,d.generation,d.channel_id,d.attempt INTO delivery
    FROM public.notification_deliveries d WHERE d.claim_token=token AND d.state='dispatching';
  PERFORM public.notesapp_record_delivery_result(token,result,after_seconds,reason);
  BEGIN
    UPDATE public.notification_attempts a SET finished_at=clock_timestamp(), status_code=http_status, outcome=result
      WHERE (a.workspace_id,a.schedule_id,a.generation,a.channel_id,a.attempt)=
        (delivery.workspace_id,delivery.schedule_id,delivery.generation,delivery.channel_id,delivery.attempt)
        AND a.finished_at IS NULL;
  EXCEPTION WHEN query_canceled OR OTHERS THEN
    -- The outbox result must survive a failure to write diagnostics.
    PERFORM public.notesapp_count_notification_diagnostics_failure();
  END;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.record_delivery_result(uuid,text,integer,text,integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.record_delivery_result(uuid,text,integer,text,integer) TO notesapp_worker;
--> statement-breakpoint
CREATE FUNCTION public.record_delivery_result(token uuid,result text,after_seconds integer,reason text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT public.record_delivery_result(token,result,after_seconds,reason,NULL);
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.record_delivery_result(uuid,text,integer,text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.record_delivery_result(uuid,text,integer,text) TO notesapp_worker;
--> statement-breakpoint
ALTER FUNCTION public.plan_due_schedules() RENAME TO notesapp_plan_due_schedules;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.notesapp_plan_due_schedules() FROM notesapp_worker;
--> statement-breakpoint
CREATE FUNCTION public.plan_due_schedules() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  BEGIN
    WITH expired AS (
      SELECT a.workspace_id,a.schedule_id,a.generation,a.channel_id,a.attempt
        FROM public.notification_attempts a
        WHERE a.started_at < now()-interval '168 hours'
        ORDER BY a.started_at LIMIT 256 FOR UPDATE SKIP LOCKED
    )
    DELETE FROM public.notification_attempts a USING expired e
    WHERE (a.workspace_id,a.schedule_id,a.generation,a.channel_id,a.attempt)=
      (e.workspace_id,e.schedule_id,e.generation,e.channel_id,e.attempt);
  EXCEPTION WHEN query_canceled OR OTHERS THEN
    PERFORM public.notesapp_count_notification_diagnostics_failure();
  END;
  RETURN public.notesapp_plan_due_schedules();
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.plan_due_schedules() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.plan_due_schedules() TO notesapp_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 65; $$;
