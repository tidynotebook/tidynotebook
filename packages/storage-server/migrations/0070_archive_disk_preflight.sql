CREATE FUNCTION public.notesapp_archive_disk_bytes() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce(sum(disk_bytes), 0)::bigint
  FROM public.archive_jobs WHERE expires_at > statement_timestamp();
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_archive_disk_bytes() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_archive_disk_bytes() TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_revoke_connected_app(p_grant text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE account uuid := public.notesapp_current_account(); u text; c text;
BEGIN
  IF account IS NULL THEN RETURN false; END IF;
  PERFORM public.notesapp_lock_account(account);
  SELECT ai.auth_user_id INTO u FROM public.account_identities ai JOIN public.accounts a ON a.id = ai.account_id
    WHERE a.id = account AND a.state = 'enabled' AND a.removed_at IS NULL;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT client_id INTO c FROM public.auth_oauth_consent WHERE id = p_grant AND user_id = u;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM public.notesapp_oauth_lock_pair(c, u);
  DELETE FROM public.auth_oauth_consent WHERE id = p_grant AND user_id = u;
  RETURN FOUND;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 71; $$;
