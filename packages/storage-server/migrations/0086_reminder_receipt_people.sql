-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notification_delivery_health()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  WITH pushes AS (
    SELECT d.recipient_id,d.provider_accepted_at,d.received_at,d.receipt_monitored,
      d.receipt_monitored AND d.received_at IS NULL
        AND EXISTS (SELECT FROM public.reminder_schedule s
          WHERE (s.workspace_id,s.id,s.generation)=(d.workspace_id,d.schedule_id,d.generation)
            AND s.state='planned')
        AND EXISTS (SELECT FROM public.notification_channels c
          WHERE (c.account_id,c.id,c.revision)=(d.recipient_id,d.channel_id,d.channel_revision)
            AND c.enabled) AS gap
    FROM public.notification_deliveries d
    WHERE d.finished_at>=now()-interval '3 days'
      AND d.provider_accepted_at BETWEEN now()-interval '3 days' AND now()-interval '5 minutes'
      AND d.receipt_id IS NOT NULL
  ), receipts AS (
    SELECT count(*) FILTER (WHERE received_at IS NULL) AS unconfirmed,
      count(*) FILTER (WHERE NOT receipt_monitored AND received_at IS NULL) AS unknown_gaps,
      count(*) FILTER (WHERE receipt_monitored) AS monitored,
      count(*) FILTER (WHERE gap) AS gaps,
      count(DISTINCT recipient_id) FILTER (WHERE gap) AS gap_recipients
    FROM pushes WHERE provider_accepted_at>=now()-interval '1 hour'
  ), late AS (
    SELECT count(*) AS receipts,count(DISTINCT d.recipient_id) AS recipients
    FROM public.notification_deliveries d
    WHERE d.received_at>=now()-interval '1 hour'
      AND d.received_at>d.provider_accepted_at+interval '5 minutes'
  ), last_receipts AS (
    SELECT d.recipient_id,max(d.received_at) AS received_at
    FROM public.notification_deliveries d
    WHERE d.received_at>=now()-interval '3 days'
    GROUP BY d.recipient_id
  ), silent AS (
    SELECT p.recipient_id,min(p.provider_accepted_at) AS since
    FROM pushes p LEFT JOIN last_receipts l USING (recipient_id)
    WHERE p.gap AND (l.received_at IS NULL OR p.provider_accepted_at>l.received_at)
    GROUP BY p.recipient_id
    HAVING count(*)>=3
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
    'unknownReceiptGaps', receipts.unknown_gaps,
    'monitoredReceipts', receipts.monitored,
    'monitoredReceiptGaps', receipts.gaps,
    'receiptGapRecipients', receipts.gap_recipients,
    'lateReceipts', late.receipts,
    'lateReceiptRecipients', late.recipients,
    -- An offline device sends no receipt either. A write by the person one day
    -- after the first lost reminder shows that the person is not away.
    'silentRecipients', (SELECT count(*) FROM silent
      WHERE EXISTS (SELECT FROM public.memberships m
        JOIN public.mutation_receipts w ON w.workspace_id=m.workspace_id AND w.actor_account_id=m.account_id
        WHERE m.account_id=silent.recipient_id AND w.created_at>=silent.since+interval '1 day')),
    'receiptResends', (SELECT count(*) FROM public.notification_deliveries d
      WHERE d.finished_at>=now()-interval '13 hours' AND d.receipt_retried_at>=now()-interval '1 hour'),
    'maxDispatchLagSeconds', (SELECT coalesce(ceil(max(extract(epoch FROM a.started_at-a.scheduled_at))),0)
      FROM public.notification_attempts a WHERE a.started_at>=now()-interval '15 minutes' AND a.attempt=1)
  ) FROM receipts,late;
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
AS $function$ SELECT 87; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
