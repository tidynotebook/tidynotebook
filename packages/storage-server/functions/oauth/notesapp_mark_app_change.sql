CREATE OR REPLACE FUNCTION public.notesapp_mark_app_change(p_workspace uuid, p_changeset uuid, p_grant text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE account uuid := public.notesapp_current_account(); source uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.changesets
    WHERE workspace_id = p_workspace AND id = p_changeset AND actor_account_id = account) THEN
    RAISE EXCEPTION 'The change belongs to another account' USING ERRCODE = '42501';
  END IF;
  SELECT s.id INTO source FROM public.app_sources s
    JOIN public.auth_oauth_consent c ON c.id = s.grant_id
    JOIN public.account_identities ai ON ai.auth_user_id = c.user_id
    WHERE s.grant_id = p_grant AND ai.account_id = account;
  -- A save waits for no other save and for no end of a grant. It has no source then.
  IF source IS NULL AND pg_try_advisory_xact_lock(hashtextextended('notesapp:app-source:' || p_grant, 0)) THEN
    PERFORM 1 FROM public.auth_oauth_consent c
      JOIN public.account_identities ai ON ai.auth_user_id = c.user_id
      WHERE c.id = p_grant AND ai.account_id = account
      FOR KEY SHARE OF c SKIP LOCKED;
    IF FOUND THEN
      INSERT INTO public.app_sources (grant_id) VALUES (p_grant) ON CONFLICT (grant_id) DO NOTHING;
      SELECT id INTO source FROM public.app_sources WHERE grant_id = p_grant;
    END IF;
  END IF;
  INSERT INTO public.app_changes (workspace_id, changeset_id, source_id) VALUES (p_workspace, p_changeset, source);
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_mark_app_change(uuid, uuid, text) TO notesapp_app;
