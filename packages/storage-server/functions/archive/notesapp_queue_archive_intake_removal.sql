CREATE OR REPLACE FUNCTION public.notesapp_queue_archive_intake_removal(p_workspace uuid, p_account uuid, p_key text, p_session text, p_generation uuid, p_observed_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_had_upload boolean DEFAULT false)
 RETURNS void
 LANGUAGE sql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  INSERT INTO public.archive_import_deletes AS queued
    (workspace_id, account_id, object_key, action, session_id, generation, due_at,
     retirement_observed_at, retirement_had_upload)
  SELECT p_workspace, p_account, p_key, action,
    CASE WHEN action = 'session' THEN p_session END, p_generation, clock_timestamp(),
    p_observed_at, p_had_upload
    FROM unnest(ARRAY['session','object']) AS action
  ON CONFLICT (object_key, action) DO UPDATE SET
    session_id = coalesce(excluded.session_id, queued.session_id),
    generation = coalesce(excluded.generation, queued.generation),
    due_at = CASE WHEN queued.retirement_delete_started AND excluded.retirement_observed_at IS NOT NULL THEN queued.due_at
      ELSE least(excluded.due_at, queued.due_at) END,
    retirement_observed_at = excluded.retirement_observed_at,
    retirement_had_upload = excluded.retirement_had_upload
$function$;
