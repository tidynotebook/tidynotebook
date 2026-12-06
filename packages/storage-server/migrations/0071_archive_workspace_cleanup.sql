CREATE INDEX archive_import_deletes_workspace_sessions ON public.archive_import_deletes (workspace_id)
  WHERE action = 'session';
--> statement-breakpoint
DO $$
BEGIN
  EXECUTE format(
    'CREATE POLICY archive_import_upload_owner_read ON public.archive_import_uploads FOR SELECT TO %I USING (true)',
    current_user
  );
END
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_queue_archive_intake_removal(
  p_workspace uuid, p_account uuid, p_key text, p_session text, p_generation uuid)
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
  INSERT INTO public.archive_import_deletes AS queued
    (workspace_id, account_id, object_key, action, session_id, generation, due_at)
  SELECT p_workspace, p_account, p_key, action,
    CASE WHEN action = 'session' THEN p_session END, p_generation, clock_timestamp()
    FROM unnest(ARRAY['session','object']) AS action
  ON CONFLICT (object_key, action) DO UPDATE SET
    session_id = coalesce(excluded.session_id, queued.session_id),
    generation = coalesce(excluded.generation, queued.generation),
    due_at = least(excluded.due_at, queued.due_at)
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_queue_workspace_archive_deletes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  intake record;
BEGIN
  -- The upload and its scheduled session cleanup can both name the intake.
  FOR intake IN
    SELECT d.account_id, d.object_key, d.session_id, d.generation
      FROM public.archive_import_deletes d
      WHERE d.workspace_id = OLD.id AND d.action = 'session'
    UNION ALL
    SELECT u.account_id, 'staging/imports/' || u.account_id || '/' || OLD.id || '/' || u.import_id || '.zip',
      u.session_id, u.generation
      FROM public.archive_import_uploads u WHERE u.workspace_id = OLD.id AND NOT u.closed
  LOOP
    PERFORM public.notesapp_queue_archive_intake_removal(
      OLD.id, intake.account_id, intake.object_key, intake.session_id, intake.generation);
  END LOOP;
  RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE TRIGGER workspace_archive_deletes BEFORE DELETE ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION public.notesapp_queue_workspace_archive_deletes();
--> statement-breakpoint
CREATE FUNCTION public.notesapp_queue_erased_archive_marker()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- An unknown multipart session must be found from its marker before that marker is deleted.
  IF NOT EXISTS (SELECT 1 FROM public.workspaces WHERE id = OLD.workspace_id) THEN
    INSERT INTO public.archive_import_deletes (workspace_id, account_id, object_key, action, due_at)
      VALUES (OLD.workspace_id, OLD.account_id, OLD.object_key, 'marker', clock_timestamp())
      ON CONFLICT DO NOTHING;
  END IF;
  RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE TRIGGER erased_archive_session_delete AFTER DELETE ON public.archive_import_deletes
  FOR EACH ROW WHEN (OLD.action = 'session') EXECUTE FUNCTION public.notesapp_queue_erased_archive_marker();
--> statement-breakpoint
CREATE FUNCTION public.notesapp_accelerate_closed_archive_upload()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  UPDATE public.archive_import_deletes
    SET due_at = least(due_at, clock_timestamp() + interval '1 hour'),
      session_id = coalesce(NEW.session_id, session_id)
    WHERE object_key = 'staging/imports/' || NEW.account_id || '/' || NEW.workspace_id || '/' || NEW.import_id || '.zip'
      AND action = 'session';
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER closed_archive_upload_delete
  AFTER INSERT OR UPDATE OF closed ON public.archive_import_uploads
  FOR EACH ROW WHEN (NEW.closed) EXECUTE FUNCTION public.notesapp_accelerate_closed_archive_upload();
--> statement-breakpoint
CREATE FUNCTION public.notesapp_confirm_archive_upload(
  p_workspace uuid, p_import uuid, p_generation uuid, p_session text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH confirmed AS (
    UPDATE public.archive_import_deletes d
      SET session_id = p_session, due_at = clock_timestamp() + interval '24 hours'
      WHERE d.object_key = 'staging/imports/' || public.notesapp_current_account() || '/' || p_workspace || '/' || p_import || '.zip'
        AND d.action = 'session' AND d.generation = p_generation
        AND EXISTS (SELECT 1 FROM public.workspaces WHERE id = p_workspace)
      RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM confirmed)
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_queue_orphaned_archive_intake(
  p_account uuid, p_workspace uuid, p_import uuid, p_generation uuid, p_session text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT public.notesapp_hold_archive_job(p_generation, p_account) OR
     EXISTS (SELECT 1 FROM public.workspaces WHERE id = p_workspace) THEN
    RETURN false;
  END IF;
  PERFORM public.notesapp_queue_archive_intake_removal(
    p_workspace, p_account, 'staging/imports/' || p_account || '/' || p_workspace || '/' || p_import || '.zip',
    p_session, NULL);
  RETURN true;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_queue_archive_intake_removal(uuid, uuid, text, text, uuid),
  public.notesapp_queue_workspace_archive_deletes(), public.notesapp_queue_erased_archive_marker(),
  public.notesapp_accelerate_closed_archive_upload(),
  public.notesapp_confirm_archive_upload(uuid, uuid, uuid, text),
  public.notesapp_queue_orphaned_archive_intake(uuid, uuid, uuid, uuid, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_confirm_archive_upload(uuid, uuid, uuid, text),
  public.notesapp_queue_orphaned_archive_intake(uuid, uuid, uuid, uuid, text) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 72; $$;
