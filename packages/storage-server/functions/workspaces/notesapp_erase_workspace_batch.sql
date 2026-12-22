-- One batch of the erase job, in its own short transaction, so a failure or
-- a stop between calls loses nothing: the next call goes on. The queue row
-- stays until the stored objects of the workspace are deleted too, so the age
-- signal covers that cleanup.
CREATE OR REPLACE FUNCTION public.notesapp_erase_workspace_batch(p_workspace_id uuid, p_limit integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  prior_purge text := coalesce(current_setting('notesapp.purge', true), '');
  done boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace_id::text)::bigint);
  IF NOT EXISTS (SELECT 1 FROM public.workspace_erasures
      WHERE workspace_id = p_workspace_id AND rows_erased_at IS NULL) THEN
    RAISE EXCEPTION 'notesapp: the workspace is not queued for erasure' USING ERRCODE = '42501';
  END IF;
  -- The history tables refuse a delete outside a purge. An error rolls the
  -- setting back with its statement, so only the normal exit restores it.
  PERFORM set_config('notesapp.purge', 'on', true);
  done := public.notesapp_erase_workspace_step(p_workspace_id, greatest(1, least(p_limit, 10000)));
  PERFORM set_config('notesapp.purge', prior_purge, true);
  RETURN done;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_erase_workspace_batch(uuid, integer) TO notesapp_app;
