ALTER FUNCTION public.begin_dispatch(uuid) RENAME TO notesapp_begin_dispatch;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.notesapp_begin_dispatch(uuid) FROM notesapp_worker;
--> statement-breakpoint
CREATE FUNCTION public.begin_dispatch(token uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE dispatch jsonb;
  delivery_id text;
BEGIN
  dispatch := public.notesapp_begin_dispatch(token);
  IF dispatch IS NULL THEN RETURN NULL; END IF;
  SELECT d.schedule_id::text || '_' || d.generation::text || '_' || d.channel_id::text
  INTO STRICT delivery_id FROM public.notification_deliveries d WHERE d.claim_token=token;
  RETURN dispatch || jsonb_build_object('deliveryId', delivery_id);
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.begin_dispatch(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.begin_dispatch(uuid) TO notesapp_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 58; $$;
