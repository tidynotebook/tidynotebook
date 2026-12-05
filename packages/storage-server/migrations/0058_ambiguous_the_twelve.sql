ALTER TABLE "installation_settings" ADD COLUMN "scheduled_account_removal" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_disable_scheduled_account_removal()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NOT public.notesapp_is_operator() THEN
    RAISE EXCEPTION 'notesapp: only the operator can stop scheduled account removal'
      USING ERRCODE = '42501';
  END IF;
  PERFORM public.notesapp_lock_installation();
  UPDATE public.installation_settings SET scheduled_account_removal = false
    WHERE scheduled_account_removal;
END
$$;
REVOKE ALL ON FUNCTION public.notesapp_disable_scheduled_account_removal() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_disable_scheduled_account_removal() TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_removal_candidates(p_horizon timestamptz)
	RETURNS TABLE (
		account_id uuid,
		email text,
		removal_at timestamptz,
		removal_notices integer)
	LANGUAGE plpgsql
	STABLE
	SECURITY DEFINER
	SET search_path = pg_catalog, public
	AS $$
	BEGIN
		IF NOT public.notesapp_is_operator() THEN
			RAISE EXCEPTION 'notesapp: only the operator reads the removals'
				USING ERRCODE = '42501';
		END IF;
		RETURN QUERY
		SELECT a.id, u.email, a.removal_at, a.removal_notices
		FROM public.accounts a
		LEFT JOIN public.account_identities ai ON ai.account_id = a.id
		LEFT JOIN public.auth_user u ON u.id = ai.auth_user_id
		WHERE (SELECT scheduled_account_removal FROM public.installation_settings)
			AND a.standing = 'locked'
			AND a.removal_at IS NOT NULL
			AND a.removal_at <= p_horizon
			AND a.removed_at IS NULL
		ORDER BY a.removal_at, a.id;
	END
	$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_remove_due_account(p_account_id uuid)
	RETURNS boolean
	LANGUAGE plpgsql
	SECURITY DEFINER
	SET search_path = pg_catalog, public
	AS $$
	BEGIN
		IF NOT public.notesapp_is_operator() THEN
			RAISE EXCEPTION 'notesapp: only the operator removes an account that is due'
				USING ERRCODE = '42501';
		END IF;
		PERFORM public.notesapp_lock_installation();
		IF (SELECT scheduled_account_removal FROM public.installation_settings) IS DISTINCT FROM true THEN
			RETURN false;
		END IF;
		IF NOT EXISTS (
			SELECT 1 FROM public.accounts a
			WHERE a.id = p_account_id
				AND a.standing = 'locked'
				AND a.removal_at IS NOT NULL
				AND a.removal_at <= now()
				AND a.removed_at IS NULL
		) THEN
			RETURN false;
		END IF;
		PERFORM public.notesapp_remove_account(p_account_id);
		RETURN true;
	END
	$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_mark_removal_notice(
		p_account_id uuid,
		p_notices integer,
		p_removal_at timestamptz)
	RETURNS boolean
	LANGUAGE plpgsql
	SECURITY DEFINER
	SET search_path = pg_catalog, public
	AS $$
	BEGIN
		IF NOT public.notesapp_is_operator() THEN
			RAISE EXCEPTION 'notesapp: only the operator records a notice'
				USING ERRCODE = '42501';
		END IF;
		PERFORM public.notesapp_lock_installation();
		IF (SELECT scheduled_account_removal FROM public.installation_settings) IS DISTINCT FROM true THEN
			RETURN false;
		END IF;
		UPDATE public.accounts SET removal_notices = p_notices
		WHERE id = p_account_id
			AND standing = 'locked'
			AND removal_at = p_removal_at
			AND removal_notices < p_notices
			AND removed_at IS NULL;
		RETURN FOUND;
	END
	$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 59; $$;
