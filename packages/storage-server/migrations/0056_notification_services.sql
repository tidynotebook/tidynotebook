-- A server that predates service channels must still return its old API shape.
CREATE POLICY notification_service_compatibility ON public.notification_channels
  AS RESTRICTIVE TO notesapp_app
  USING (kind IN ('ntfy', 'webpush') OR current_setting('notesapp.notification_services', true) = 'on');
--> statement-breakpoint
-- Apply lock screen preferences to channels an older server cannot see.
CREATE FUNCTION public.notesapp_update_channel_privacy() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  UPDATE public.notification_channels SET show_task_name=NEW.task_show_name
  WHERE account_id=NEW.account_id AND show_task_name<>NEW.task_show_name;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_update_channel_privacy() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER update_channel_privacy AFTER UPDATE OF task_show_name ON public.account_preferences
FOR EACH ROW WHEN (OLD.task_show_name IS DISTINCT FROM NEW.task_show_name)
EXECUTE FUNCTION public.notesapp_update_channel_privacy();
--> statement-breakpoint
CREATE FUNCTION public.claim_deliveries(kinds text[]) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH expired AS (
    SELECT d.workspace_id,d.schedule_id,d.generation,d.channel_id
    FROM public.notification_deliveries d
    JOIN public.reminder_schedule s ON (s.workspace_id,s.id)=(d.workspace_id,d.schedule_id)
    WHERE (s.instant < now()-interval '12 hours' OR s.generation<>d.generation) AND (
      d.state IN ('pending','retry') OR
      (d.state IN ('claimed','dispatching') AND d.claim_expiry<=now()))
    ORDER BY d.next_attempt,d.workspace_id,d.schedule_id,d.generation,d.channel_id
    LIMIT 64 FOR UPDATE OF d SKIP LOCKED
  ), removed AS (
    DELETE FROM public.notification_deliveries d USING expired e
    WHERE (d.workspace_id,d.schedule_id,d.generation,d.channel_id)=(e.workspace_id,e.schedule_id,e.generation,e.channel_id)
  ), candidate AS (
    SELECT d.workspace_id,d.schedule_id,d.generation,d.channel_id
    FROM public.notification_deliveries d
    JOIN public.reminder_schedule s ON (s.workspace_id,s.id,s.generation)=(d.workspace_id,d.schedule_id,d.generation)
    JOIN public.notification_channels c ON (c.account_id,c.id)=(d.recipient_id,d.channel_id)
    WHERE c.kind=ANY(kinds) AND s.instant >= now()-interval '12 hours' AND (
      (d.state IN ('pending','retry') AND d.next_attempt<=now()) OR
      (d.state IN ('claimed','dispatching') AND d.claim_expiry<=now()))
    ORDER BY d.next_attempt,d.workspace_id,d.schedule_id,d.generation,d.channel_id
    LIMIT 1 FOR UPDATE OF d SKIP LOCKED
  )
  UPDATE public.notification_deliveries d
  SET state='claimed',claim_token=gen_random_uuid(),claim_expiry=now()+interval '60 seconds'
  FROM candidate c WHERE (d.workspace_id,d.schedule_id,d.generation,d.channel_id)=(c.workspace_id,c.schedule_id,c.generation,c.channel_id)
  RETURNING d.claim_token;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.claim_deliveries(text[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.claim_deliveries(text[]) TO notesapp_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.claim_deliveries() RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT public.claim_deliveries(ARRAY['ntfy','webpush']);
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 57; $$;
