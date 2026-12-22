CREATE OR REPLACE FUNCTION public.notesapp_cancel_channel_deliveries()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
END $function$;
