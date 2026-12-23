ALTER TABLE "auth_oauth_refresh_token" ADD COLUMN "used_at" timestamp with time zone DEFAULT now();--> statement-breakpoint
-- A token from before this column counts as used, because no record shows that nobody received it.
ALTER TABLE "auth_oauth_refresh_token" ALTER COLUMN "used_at" DROP DEFAULT;--> statement-breakpoint
-- Each registered client can ask for the access that keeps its connection.
UPDATE "auth_oauth_client" SET "scopes" = array_append("scopes", 'offline_access') WHERE "scopes" IS NOT NULL AND NOT ('offline_access' = ANY("scopes"));--> statement-breakpoint
CREATE INDEX "auth_oauth_refresh_token_replay_idx" ON "auth_oauth_refresh_token" USING btree ("rotation_replay_expires_at") WHERE "auth_oauth_refresh_token"."rotation_replay_response" is not null;
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_bound_oauth_clients()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('notesapp:oauth-client-bound')::bigint);
  IF (SELECT count(*) FROM public.auth_oauth_client c WHERE NOT EXISTS (
    SELECT 1 FROM public.auth_oauth_consent g WHERE g.client_id = c.client_id)) >= 1000 THEN
    RAISE EXCEPTION 'notesapp: the OAuth client bound is full' USING ERRCODE = '54000';
  END IF;
  RETURN NEW;
END $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_bound_oauth_clients() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_oauth_session_deleting()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE c record;
BEGIN
  PERFORM public.notesapp_lock_account(public.notesapp_oauth_account(OLD.user_id));
  FOR c IN SELECT client_id FROM public.auth_oauth_access_token WHERE user_id = OLD.user_id
    UNION SELECT client_id FROM public.auth_oauth_refresh_token WHERE user_id = OLD.user_id ORDER BY client_id LOOP
    PERFORM public.notesapp_oauth_lock_pair(c.client_id, OLD.user_id);
  END LOOP;
  RETURN OLD;
END $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_oauth_session_deleting() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_oauth_token_identity(p_digest text, p_resource text)
 RETURNS TABLE(account_id uuid, auth_user_id text, standing public.account_standing, grant_id text, scopes text[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE token public.auth_oauth_access_token%ROWTYPE;
BEGIN
  SELECT t.* INTO token FROM public.auth_oauth_access_token t WHERE t.token = p_digest;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM public.notesapp_oauth_lock_pair(token.client_id, token.user_id);
  RETURN QUERY WITH usable AS (
    SELECT t.* FROM public.auth_oauth_access_token t JOIN public.auth_oauth_client c ON c.client_id = t.client_id
    WHERE t.id = token.id AND t.revoked IS NULL AND t.expires_at > clock_timestamp()
      AND t.resources = ARRAY[p_resource] AND c.disabled IS NOT TRUE
  ), used AS (
    UPDATE public.auth_oauth_client c SET last_used_at = clock_timestamp() FROM usable t WHERE c.client_id = t.client_id
      AND (c.last_used_at IS NULL OR c.last_used_at < now() - interval '1 day')
  ), received AS (
    UPDATE public.auth_oauth_refresh_token r SET used_at = clock_timestamp() FROM usable t
      WHERE r.id = t.refresh_id AND r.used_at IS NULL
  ) SELECT a.id, ai.auth_user_id, public.notesapp_effective_standing(a), c.id, ARRAY(SELECT scope FROM unnest(t.scopes) AS scope WHERE scope = ANY(c.scopes))
    FROM usable t JOIN public.auth_oauth_consent c ON c.client_id = t.client_id AND c.user_id = t.user_id
    JOIN public.account_identities ai ON ai.auth_user_id = t.user_id
    JOIN public.accounts a ON a.id = ai.account_id WHERE a.state = 'enabled' AND a.removed_at IS NULL;
END $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_oauth_token_identity(text, text) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_oauth_token_identity(text, text) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 85; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
