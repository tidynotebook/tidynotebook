CREATE INDEX "deliveries_received_idx" ON "notification_deliveries" USING btree ("received_at");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notification_delivery_health() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH receipts AS (
    SELECT count(*) FILTER (WHERE d.received_at IS NULL) AS unconfirmed,
      count(*) FILTER (WHERE NOT d.receipt_monitored AND d.received_at IS NULL) AS unknown_gaps,
      count(*) FILTER (WHERE d.receipt_monitored) AS monitored,
      count(*) FILTER (
        WHERE d.receipt_monitored AND d.received_at IS NULL
          AND EXISTS (SELECT FROM public.reminder_schedule s
            WHERE (s.workspace_id,s.id,s.generation)=(d.workspace_id,d.schedule_id,d.generation)
              AND s.state='planned')
          AND EXISTS (SELECT FROM public.notification_channels c
            WHERE (c.account_id,c.id,c.revision)=(d.recipient_id,d.channel_id,d.channel_revision)
              AND c.enabled)
      ) AS gaps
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
    'unknownReceiptGaps', receipts.unknown_gaps,
    'monitoredReceipts', receipts.monitored,
    'monitoredReceiptGaps', receipts.gaps,
    'lateReceipts', (SELECT count(*) FROM public.notification_deliveries d
      WHERE d.received_at>=now()-interval '1 hour'
        AND d.received_at>d.provider_accepted_at+interval '5 minutes'),
    'receiptResends', (SELECT count(*) FROM public.notification_deliveries d
      WHERE d.finished_at>=now()-interval '13 hours' AND d.receipt_retried_at>=now()-interval '1 hour'),
    'maxDispatchLagSeconds', (SELECT coalesce(ceil(max(extract(epoch FROM a.started_at-a.scheduled_at))),0)
      FROM public.notification_attempts a WHERE a.started_at>=now()-interval '15 minutes' AND a.attempt=1)
  ) FROM receipts;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 70; $$;
