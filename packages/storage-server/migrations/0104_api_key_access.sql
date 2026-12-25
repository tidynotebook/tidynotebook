ALTER TABLE "api_keys" ADD COLUMN "read_only" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 105; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_add_api_key(p_id uuid, p_name text, p_digest text, p_days integer, p_read_only boolean)
 RETURNS TABLE(key_id uuid, name text, created_at timestamp with time zone, expires_at timestamp with time zone, last_used_at timestamp with time zone, read_only boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE account uuid := public.notesapp_current_account();
BEGIN
  -- The account lock orders creation, disable, removal and the bound.
  PERFORM 1 FROM public.accounts a WHERE a.id = account AND a.state = 'enabled'
    AND a.removed_at IS NULL AND public.notesapp_effective_standing(a) = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'notesapp: key creation is refused' USING ERRCODE = '42501'; END IF;
  IF p_days IS NULL OR p_days < 1 OR p_days > 365 OR p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$'
    OR p_name IS NULL OR char_length(p_name) NOT BETWEEN 1 AND 80 OR p_name <> btrim(p_name)
    OR p_name ~ '[[:cntrl:]]' OR p_read_only IS NULL THEN
    RAISE EXCEPTION 'notesapp: key input is refused' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.api_keys k WHERE k.account_id = account) >= 25 THEN RETURN; END IF;
  RETURN QUERY INSERT INTO public.api_keys AS k (id, account_id, name, token_digest, expires_at, read_only)
    VALUES (p_id, account, p_name, p_digest, now() + p_days * interval '1 day', p_read_only)
    RETURNING k.id, k.name, k.created_at, k.expires_at, k.last_used_at, k.read_only;
END $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_add_api_key(uuid, text, text, integer, boolean) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_add_api_key(uuid, text, text, integer, boolean) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_api_key_access(p_digest text)
 RETURNS TABLE(account_id uuid, auth_user_id text, standing public.account_standing, email text, name text, read_only boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  RETURN QUERY WITH used AS (
    UPDATE public.api_keys k SET last_used_at = now()
    FROM public.accounts a
    WHERE k.token_digest = p_digest AND k.expires_at > now()
      AND a.id = k.account_id AND a.state = 'enabled' AND a.removed_at IS NULL
    RETURNING k.account_id, k.read_only
  ) SELECT a.id, ai.auth_user_id, public.notesapp_effective_standing(a), u.email, u.name, k.read_only
    FROM used k JOIN public.accounts a ON a.id = k.account_id
    JOIN public.account_identities ai ON ai.account_id = a.id
    JOIN public.auth_user u ON u.id = ai.auth_user_id;
END $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_api_key_access(text) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_api_key_access(text) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_api_key_identity(p_digest text)
 RETURNS TABLE(account_id uuid, auth_user_id text, standing public.account_standing, email text, name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  -- Only a server version that knows no read-only key calls this function, and
  -- it would let the key write. So a read-only key has no identity here.
  RETURN QUERY WITH used AS (
    UPDATE public.api_keys k SET last_used_at = now()
    FROM public.accounts a
    WHERE k.token_digest = p_digest AND k.expires_at > now() AND NOT k.read_only
      AND a.id = k.account_id AND a.state = 'enabled' AND a.removed_at IS NULL
    RETURNING k.account_id
  ) SELECT a.id, ai.auth_user_id, public.notesapp_effective_standing(a), u.email, u.name
    FROM used k JOIN public.accounts a ON a.id = k.account_id
    JOIN public.account_identities ai ON ai.account_id = a.id
    JOIN public.auth_user u ON u.id = ai.auth_user_id;
END $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_api_key_identity(text) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_api_key_identity(text) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_api_keys()
 RETURNS TABLE(key_id uuid, name text, created_at timestamp with time zone, expires_at timestamp with time zone, last_used_at timestamp with time zone, read_only boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT k.id, k.name, k.created_at, k.expires_at, k.last_used_at, k.read_only
  FROM public.api_keys k WHERE k.account_id = public.notesapp_current_account()
  ORDER BY k.created_at DESC, k.id;
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_api_keys() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_api_keys() TO notesapp_app;
