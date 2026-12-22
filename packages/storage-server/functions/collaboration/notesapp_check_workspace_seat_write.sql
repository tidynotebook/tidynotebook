CREATE OR REPLACE FUNCTION public.notesapp_check_workspace_seat_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- The invitation status and membership now reflect the projected count.
    PERFORM public.notesapp_check_owner_seats(NEW.workspace_id, ARRAY[]::text[]);
  ELSE
    PERFORM public.notesapp_require_workspace_collaboration(NEW.workspace_id);
    PERFORM public.notesapp_check_owner_seats(NEW.workspace_id, ARRAY[NEW.email]);
  END IF;
  RETURN NEW;
END $function$;
