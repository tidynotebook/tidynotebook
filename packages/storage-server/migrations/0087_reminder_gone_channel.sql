-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notification_delivery_health()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  WITH pushes AS (
    SELECT d.recipient_id,d.received_at,d.receipt_monitored,
      d.receipt_monitored AND d.received_at IS NULL
        AND EXISTS (SELECT FROM public.reminder_schedule s
          WHERE (s.workspace_id,s.id,s.generation)=(d.workspace_id,d.schedule_id,d.generation)
            AND s.state='planned')
        AND EXISTS (SELECT FROM public.notification_channels c
          WHERE (c.account_id,c.id,c.revision)=(d.recipient_id,d.channel_id,d.channel_revision)
            AND c.enabled) AS gap,
      -- A push of the last hour cannot be more than one hour late. A device that
      -- was off for longer than that gives its late receipts for older pushes.
      d.receipt_monitored AND d.received_at IS NOT NULL
        AND d.received_at>d.provider_accepted_at+interval '5 minutes' AS late
    FROM public.notification_deliveries d
    WHERE d.finished_at>=now()-interval '1 hour'
      AND d.provider_accepted_at BETWEEN now()-interval '1 hour' AND now()-interval '5 minutes'
      AND d.receipt_id IS NOT NULL
  ), receipts AS (
    SELECT count(*) FILTER (WHERE received_at IS NULL) AS unconfirmed,
      count(*) FILTER (WHERE NOT receipt_monitored AND received_at IS NULL) AS unknown_gaps,
      count(*) FILTER (WHERE receipt_monitored) AS monitored,
      count(*) FILTER (WHERE gap) AS gaps,
      count(*) FILTER (WHERE late) AS late,
      count(DISTINCT recipient_id) FILTER (WHERE gap OR late) AS failure_recipients
    FROM pushes
  ), finished AS (
    -- A second send that finds no channel leaves its delivery accepted.
    SELECT d.recipient_id,d.state,d.received_at,d.received_at IS NULL
        AND EXISTS (SELECT FROM public.notification_attempts a
          WHERE (a.workspace_id,a.schedule_id,a.generation,a.channel_id,a.attempt)=
            (d.workspace_id,d.schedule_id,d.generation,d.channel_id,d.attempt)
            AND a.outcome='gone' AND a.status_code IN (404,410)) AS gone
    FROM public.notification_deliveries d
    WHERE d.finished_at>=now()-interval '1 hour'
  ), deliveries AS (
    SELECT count(*) FILTER (WHERE state='dead_letter' AND received_at IS NULL AND NOT gone) AS dead_letters,
      count(DISTINCT recipient_id) FILTER (WHERE gone) AS gone_recipients,
      count(DISTINCT recipient_id) FILTER (WHERE gone OR state NOT IN ('cancelled','stale')) AS finished_recipients
    FROM finished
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
    -- The answers 404 and 410 say that this channel does not exist any more. They
    -- have their own counts, because the same answer for many people is a fault.
    'failedAttempts', (SELECT count(*) FROM public.notification_attempts a
      WHERE a.started_at>=now()-interval '15 minutes' AND a.outcome IN ('retry','gone','refused','uncertain')
        AND (a.outcome='gone' AND a.status_code IN (404,410)) IS NOT TRUE),
    'deadLetters', deliveries.dead_letters,
    'goneRecipients', deliveries.gone_recipients,
    'finishedRecipients', deliveries.finished_recipients,
    'acceptedWithoutReceipt', receipts.unconfirmed,
    'unknownReceiptGaps', receipts.unknown_gaps,
    'monitoredReceipts', receipts.monitored,
    'monitoredReceiptGaps', receipts.gaps,
    'lateReceipts', receipts.late,
    'receiptFailureRecipients', receipts.failure_recipients,
    'receiptResends', (SELECT count(*) FROM public.notification_deliveries d
      WHERE d.finished_at>=now()-interval '13 hours' AND d.receipt_retried_at>=now()-interval '1 hour'),
    'maxDispatchLagSeconds', (SELECT coalesce(ceil(max(extract(epoch FROM a.started_at-a.scheduled_at))),0)
      FROM public.notification_attempts a WHERE a.started_at>=now()-interval '15 minutes' AND a.attempt=1)
  ) FROM receipts,deliveries;
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notification_delivery_health() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notification_delivery_health() TO notesapp_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 88; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
