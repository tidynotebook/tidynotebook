CREATE OR REPLACE FUNCTION public.notesapp_notify_invite_seats()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  PERFORM public.notesapp_notify_owner_seats(public.notesapp_workspace_owner(NEW.workspace_id));
  RETURN NEW;
END $function$;
