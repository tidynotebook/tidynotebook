-- Registration creates the personal workspace in its own transaction. The
-- trigger records pending work even when the new account starts locked.
CREATE OR REPLACE FUNCTION public.notesapp_pending_welcome_note()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NEW.personal THEN
    INSERT INTO public.workspace_welcome_notes(workspace_id) VALUES (NEW.id);
  END IF;
  RETURN NEW;
END $function$;
