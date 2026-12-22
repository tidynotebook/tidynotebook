CREATE OR REPLACE FUNCTION public.notesapp_queue_erased_archive_marker()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  -- An unknown multipart session must be found from its marker before that marker is deleted.
  IF NOT EXISTS (SELECT 1 FROM public.workspaces WHERE id = OLD.workspace_id) OR
     NOT EXISTS (SELECT 1 FROM public.accounts WHERE id = OLD.account_id AND removed_at IS NULL) THEN
    INSERT INTO public.archive_import_deletes (workspace_id, account_id, object_key, action, due_at)
      VALUES (OLD.workspace_id, OLD.account_id, OLD.object_key, 'marker', clock_timestamp())
      ON CONFLICT DO NOTHING;
  END IF;
  RETURN OLD;
END
$function$;
