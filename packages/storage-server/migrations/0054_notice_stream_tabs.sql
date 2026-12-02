DROP INDEX "stream_reservations_account_idx";--> statement-breakpoint
ALTER TABLE "stream_reservations" ADD COLUMN "tab_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "stream_reservations_account_tab_idx" ON "stream_reservations" USING btree ("account_id","tab_id");--> statement-breakpoint
CREATE FUNCTION public.notesapp_reserve_stream(
    p_id uuid, p_account_id uuid, p_tab_id uuid, p_ttl_ms integer, p_limit integer)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog, public
  AS $$
  DECLARE
    held integer;
  BEGIN
    PERFORM pg_advisory_xact_lock(
      hashtext('notesapp:stream:' || p_account_id::text)::bigint);
    DELETE FROM public.stream_reservations
      WHERE account_id = p_account_id
        AND (expires_at <= clock_timestamp() OR tab_id = p_tab_id);
    SELECT count(*) INTO held FROM public.stream_reservations
      WHERE account_id = p_account_id;
    IF held >= p_limit THEN
      RETURN false;
    END IF;
    INSERT INTO public.stream_reservations (id, account_id, tab_id, expires_at)
      VALUES (p_id, p_account_id, p_tab_id,
        clock_timestamp() + p_ttl_ms * interval '1 millisecond');
    RETURN true;
  END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_reserve_stream(uuid, uuid, uuid, integer, integer) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_reserve_stream(uuid, uuid, uuid, integer, integer) TO notesapp_app;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_reserve_stream(
    p_id uuid, p_account_id uuid, p_ttl_ms integer, p_limit integer)
  RETURNS boolean
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path = pg_catalog, public
  AS $$
    SELECT public.notesapp_reserve_stream(p_id, p_account_id, NULL, p_ttl_ms, p_limit)
  $$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 55; $$;
